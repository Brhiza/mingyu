const dataField = 'data:';
const doneMarker = '[DONE]';
const utf8Bom = [0xef, 0xbb, 0xbf];

export type SseTerminalEvent = { type: 'done' };
type SseEvent = SseTerminalEvent | { type: 'data'; data: string };
const doneEvent: SseTerminalEvent = { type: 'done' };

/** Scan LF, CR and CRLF without requiring complete lines in each chunk. */
function createSseLineFramer<Chunk extends string | Uint8Array>(
  codeAt: (chunk: Chunk, index: number) => number,
  linePart: (chunk: Chunk, start: number, end: number) => void,
  lineEnd: (empty: boolean) => boolean | void,
) {
  let afterCr = false;
  let hasLinePart = false;
  return {
    push(chunk: Chunk, start = 0): number | undefined {
      if (start === chunk.length) return undefined;
      if (afterCr && codeAt(chunk, start) === 10) start++;
      afterCr = false;
      let partStart = start;
      for (let index = start; index < chunk.length; index++) {
        const code = codeAt(chunk, index);
        if (code !== 10 && code !== 13) continue;
        if (index > partStart) {
          linePart(chunk, partStart, index);
          hasLinePart = true;
        }
        const stop = lineEnd(!hasLinePart);
        hasLinePart = false;
        if (code === 13) {
          if (codeAt(chunk, index + 1) === 10) index++;
          else afterCr = index + 1 === chunk.length;
        }
        if (stop) return index + 1;
        partStart = index + 1;
      }
      if (partStart < chunk.length) {
        linePart(chunk, partStart, chunk.length);
        hasLinePart = true;
      }
      return undefined;
    },
    hasPartialLine: () => hasLinePart,
  };
}

export function createSseEventDecoder(emit: (event: SseEvent) => boolean | void) {
  let line = '';
  const dataLines: string[] = [];
  const framer = createSseLineFramer<string>((chunk, index) => chunk.charCodeAt(index),
    (chunk, start, end) => { line += chunk.slice(start, end); },
    (empty) => {
      if (line.startsWith(dataField)) dataLines.push(line.slice(dataField.length).replace(/^ /, ''));
      line = '';
      if (empty && dataLines.length) {
        const data = dataLines.join('\n');
        dataLines.length = 0;
        return emit(data.trim() === doneMarker ? doneEvent : { type: 'data', data });
      }
    });
  return {
    push: (chunk: string) => framer.push(chunk),
    hasPendingData: () => dataLines.length > 0 || (framer.hasPartialLine() && Boolean(line.trim())),
  };
}

/** Match the terminal frame without buffering full lines or decoding unrelated events. */
export function createSseTerminalScanner() {
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  let bomOffset = 0;
  let fieldOffset = 0;
  let markerOffset = 0;

  function matchMarker(bytes?: Uint8Array) {
    const payload = bytes ? decoder.decode(bytes, { stream: true }) : decoder.decode();
    if (markerOffset < 0) return;
    const text = markerOffset === 0 ? payload.trimStart() : payload;
    const remaining = doneMarker.slice(markerOffset);
    const prefix = text.slice(0, remaining.length);
    markerOffset = remaining.startsWith(prefix) && !text.slice(prefix.length).trim()
      ? markerOffset + prefix.length : -1;
  }

  const framer = createSseLineFramer<Uint8Array>((chunk, index) => chunk[index],
    (chunk, start, end) => {
      while (start < end && fieldOffset >= 0 && fieldOffset < dataField.length) {
        fieldOffset = chunk[start++] === dataField.charCodeAt(fieldOffset) ? fieldOffset + 1 : -1;
      }
      if (fieldOffset === dataField.length && markerOffset >= 0 && start < end) {
        matchMarker(chunk.subarray(start, end));
      }
    },
    (empty) => {
      if (empty) {
        if (markerOffset === doneMarker.length) return true;
        markerOffset = 0;
      }
      if (fieldOffset === dataField.length) {
        matchMarker();
        // A newline between data fields cannot occur within the marker.
        if (markerOffset > 0 && markerOffset < doneMarker.length) markerOffset = -1;
      }
      fieldOffset = 0;
      return false;
    });

  return (chunk: Uint8Array): { event: SseTerminalEvent; end: number } | undefined => {
    let start = 0;
    while (bomOffset < utf8Bom.length && start < chunk.length) {
      if (chunk[start] !== utf8Bom[bomOffset]) {
        if (bomOffset > 0) framer.push(Uint8Array.from(utf8Bom.slice(0, bomOffset)));
        bomOffset = utf8Bom.length;
        break;
      }
      bomOffset++;
      start++;
    }
    const end = framer.push(chunk, start);
    if (end !== undefined) return { event: doneEvent, end };
    return undefined;
  };
}
