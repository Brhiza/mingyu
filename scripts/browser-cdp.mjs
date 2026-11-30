export function createCdpConnection(socket, timeoutMs = 15_000) {
  const pending = new Map();
  const runtimeErrors = [];
  let id = 0;
  let failure;
  let opened;
  let failedToOpen;
  const ready = new Promise((resolve, reject) => {
    opened = resolve;
    failedToOpen = reject;
  });
  const openingTimer = setTimeout(() => fail(new Error('CDP 连接超时')), timeoutMs);

  function fail(error) {
    if (failure) return;
    failure = error;
    clearTimeout(openingTimer);
    failedToOpen(error);
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  }

  socket.addEventListener('open', () => {
    clearTimeout(openingTimer);
    opened();
  }, { once: true });
  socket.addEventListener('close', () => fail(new Error('CDP 连接已关闭')));
  socket.addEventListener('error', () => fail(new Error('CDP 连接失败')));
  socket.addEventListener('message', ({ data }) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch (error) {
      fail(error);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const details = msg.params?.exceptionDetails;
      runtimeErrors.push(details?.exception?.description ?? details?.text ?? 'Unknown exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      runtimeErrors.push(msg.params.args?.map((arg) => arg.value ?? arg.description).join(' ') || 'console.error');
    }
    const call = pending.get(msg.id);
    if (!call) return;
    pending.delete(msg.id);
    clearTimeout(call.timer);
    if (msg.error) call.reject(new Error(msg.error.message));
    else call.resolve(msg.result);
  });

  function send(method, params = {}) {
    if (failure) return Promise.reject(failure);
    return new Promise((resolve, reject) => {
      const commandId = ++id;
      const timer = setTimeout(() => fail(new Error(`CDP 命令超时（${method}）`)), timeoutMs);
      pending.set(commandId, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ id: commandId, method, params }));
      } catch (error) {
        fail(error);
      }
    });
  }

  return {
    ready, send, runtimeErrors,
    close() {
      fail(new Error('CDP 连接已关闭'));
      socket.close();
    },
  };
}
