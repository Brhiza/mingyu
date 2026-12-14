import {
  calendarExamples, LOCAL_API_ORIGIN, pythonClientExample, type ApiDocsModel,
} from './schema-fields';

function escapeMdCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function renderApiDocsMarkdown(model: ApiDocsModel, baseUrl: string): string {
  const origin = baseUrl.replace(/\/+$/, '');
  const lines: string[] = [];

  lines.push('# 命语 V2 HTTP REST API 完整接入文档 / Mingyu V2 HTTP REST API Guide');
  lines.push('');
  lines.push(`> 本文档由当前服务真实的 Schema、提示词目录与可用示例自动生成，覆盖全部 ${model.methodCount} 种术数方法，供开发者与 AI Agent 直接阅读和接入。`);
  lines.push('');
  lines.push('## Quickstart for Global Developers & AI Agents (English)');
  lines.push('');
  lines.push(`- **Base URL**: \`${baseUrl}\` (replace with your deployed origin, or \`${LOCAL_API_ORIGIN}\` locally).`);
  lines.push(`- **Compact Router MCP (Recommended for AI Agents)**: \`${origin}/mcp?mode=router\` (4 tools: \`list_methods\`, \`get_method_schema\`, \`calculate\`, \`reprompt\` — ~97% smaller context footprint than full mode).`);
  lines.push('- **Multilingual AI Output (`outputLanguage`)**: Pass optional `"outputLanguage"` in `POST /api/calculate`, `POST /api/prompt`, or MCP `calculate` / `reprompt` (supports `"en"`, `"zh-TW"`, `"ja"`, `"ko"`, `"vi"`, or any language tag/name; defaults to Simplified Chinese `zh-CN`). Deterministic chart `data` stays unchanged while `prompt.text` enforces mainstream metaphysics terminology for that language.');
  lines.push('- **Low-Token Follow-ups**: Send `"responseMode": "compact"` in `POST /api/calculate` to receive `summary`, `prompt.text`, and `repromptToken`, then pass `{ "repromptToken": "...", "question": "..." }` to `POST /api/prompt` without re-casting.');
  lines.push('');
  lines.push(`- **服务基础地址（示例）**：\`${baseUrl}\`（接入时请替换为实际部署域名，例如本地开发通常为 \`${LOCAL_API_ORIGIN}\`）`);
  lines.push('- **数据格式与跨域**：全接口使用 `application/json; charset=utf-8`，支持标准浏览器跨域（CORS 与 `OPTIONS` 预检）。');
  lines.push('- **OpenAPI 3.1 规范**：`/openapi.json`（可直接导入 Dify、Coze、FastGPT、n8n、Swagger）。');
  lines.push('- **MCP 极简路由模式**：`/mcp?mode=router` 提供 4 个核心工具（`list_methods` / `get_method_schema` / `calculate` / `reprompt`）。');
  lines.push(`- **术数方法数量**：${model.methodCount} 项，以方法注册表为准。`);
  lines.push('- **多语言输出（`outputLanguage`）**：在 `/api/calculate`、`/api/prompt` 或 MCP 中传入可选 `outputLanguage`（如 `"en"`、`"zh-TW"`、`"ja"`、`"ko"`、`"vi"` 或任意语种），即可让 AI 按对应语言与国际主流术数术语解读，原盘结构化 `data` 保持不变。');
  lines.push('- **访问令牌（可选）**：若服务端配置了 `ACCESS_TOKEN` 环境变量，所有 `/api/*` 与 `/mcp` 请求须附带请求头 `Authorization: Bearer <你的令牌>`；未配置时公开访问。');
  lines.push('- **请求体上限**：单次请求体最大 1 MiB（1,048,576 字节）。');
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 一、核心端点总览');
  lines.push('');
  lines.push('| 方法 | 路径 | 用途 | 关键参数 / 请求体 |');
  lines.push('| --- | --- | --- | --- |');
  lines.push('| `GET` | `/api/health` | 健康检查，返回运行状态与开放方法数量 | 无 |');
  lines.push('| `GET` | `/api/methods` | 查询当前服务开放的所有术数方法 ID | 无 |');
  lines.push('| `GET` | `/api/schema` | 获取所有（或指定）术数的输入 JSON Schema 与追问 Schema | 可选 `?method=bazi`（不传则返回全部） |');
  lines.push('| `GET` | `/api/prompts` | 获取所有（或指定）术数的提示词主题、流派与范围选项 | 可选 `?method=bazi` |');
  lines.push('| `POST` | `/api/calculate` | 执行排盘/占卜计算；可选 `responseMode: "compact"` 与 `outputLanguage` | `{ "method": "方法名", "input": { ... }, "responseMode"?: "full" \\| "compact", "outputLanguage"?: "en" }` |');
  lines.push('| `POST` | `/api/prompt` | 基于 `repromptToken` 或完整 `result` 生成追问提示词（免重排，支持 `outputLanguage`） | `{ "repromptToken": "...", "question": "新问题", "outputLanguage"?: "en" }` |');
  lines.push('| `GET` | `/openapi.json` | 导出标准 OpenAPI 3.1 规范文件（静态资产） | 无 |');
  lines.push('');
  lines.push('## 二、标准接入三步走（AI 与后端必读）');
  lines.push('');
  lines.push('1. **确认方法与参数**：先调用 `GET /api/methods` 确认目标服务启用了哪些方法；如不确定字段，可拉取 `GET /api/schema?method=<方法名>` 和 `GET /api/prompts?method=<方法名>`。');
  lines.push('2. **首次计算并保存结果（推荐 AI Agent 使用 `compact` 省 Token 模式）**：');
  lines.push('   - 向 `POST /api/calculate` 发送 `{ "method": "<方法名>", "input": { ... }, "responseMode": "compact" }`。');
  lines.push('   - `compact` 模式只返回 `summary`、`prompt.text` 与压缩的 `repromptToken`，省略数十至数百 KB 的 `data` 原始树，避免大模型上下文溢出或截断。');
  lines.push('   - 若省略 `responseMode` 或传 `"full"`，则返回完整 `data` 结构供前端渲染与业务入库。');
  lines.push('3. **多轮追问（复用原盘，切勿重新抽牌/起卦）**：');
  lines.push('   - 针对同一命盘或同一卦象继续提问时，直接传入第 2 步拿到的 `repromptToken` 与新 `question`：`POST /api/prompt` 提交 `{ "repromptToken": "<令牌>", "question": "<新问题>" }`（也可传完整 `result` 对象）。');
  lines.push('   - 追问可选传 `prompt`（省略时沿用原结果中的 `promptOptions`；传 `{}` 可恢复默认）和带时区的 `currentTime`（仅改变提示词参考时间，不改变原盘）。');
  lines.push('   - 多数术数会在追问时根据保存的输入重算核对盘面，若篡改 `data` 会返回 `400` 校验失败。');
  lines.push('');
  lines.push('### 分页、时间范围与错误码约定');
  lines.push('');
  lines.push('- **游标分页**：`almanac`、`zhouyi`（检索）、`character-query`（筛选）、`bazi-synastry` / `ziwei-synastry`（变化事实比较）通过 `data.page.nextOffset` 或 `nextOffset` 续取；`astrolabe-range`、`qizheng-range` 通过 `nextCursor` 逐秒分页（`qimen-lifetime` / `bazi-synastry` 候选索引通过 `nextIndex`）。');
  lines.push('- **时间与地理精度**：出生盘若涉及真太阳时、西洋星盘或七政四余，须提供准确 `timezone`（或 `timeZoneId`）与经纬度（`latitude` / `longitude`）；不确定的出生时间请使用 `birthRange` 或对应 `-range` 方法，不要自行猜测。');
  const inlineCode = (value: string) => '`' + value + '`';
  lines.push(`- **追问请求字段** ${model.protocol.reprompt.map(inlineCode).join('、')}。传入 \`repromptToken\`，或同时传入 \`method\` 和同一术数的 \`result\`。`);
  lines.push(`- **结构化错误字段** ${model.protocol.errors.map(inlineCode).join('、')}。使用 \`code\` 判断错误语义，使用 \`message\`（与 \`error\` 等价字符串）展示提示，使用 \`issues\` 获取字段级问题明细。`);
  lines.push(`- **错误码与默认状态** ${model.protocol.codes.map(inlineCode).join('、')}。`);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(`## 三、全部 ${model.methodCount} 种术数方法参数与示例清单`);
  lines.push('');

  for (const { group, entries } of model.groups) {
    lines.push(`### 分类：${group.label} / ${group.labelEn}`);
    lines.push('');
    for (const entry of entries) {
      lines.push(`#### \`${entry.method}\` · ${entry.label} / ${entry.enLabel}`);
      lines.push('');
      lines.push(`- **用途说明**：${entry.description}`);
      lines.push(`- **提示词选项（\`prompt\`）**：${entry.promptSummary}`);
      lines.push('');
      if (entry.fields.length) {
        lines.push('| 参数路径 | 类型 | 必填 | 说明 |');
        lines.push('| --- | --- | --- | --- |');
        for (const row of entry.fields) {
          lines.push(`| \`${escapeMdCell(row.path)}\` | \`${escapeMdCell(row.type)}\` | ${row.required ? '是' : '否'} | ${escapeMdCell(row.description)} |`);
        }
        lines.push('');
      }
      lines.push('请求示例（`POST /api/calculate`）：');
      lines.push('');
      lines.push('```json');
      lines.push(JSON.stringify(entry.examplePayload, null, 2));
      lines.push('```');
      lines.push('');
      if (entry.method === 'calendar') {
        lines.push('历法查询支持 `lunar-conversion`、`solar-term`、`moon-phase`、`time-scales`、`true-solar`、`solar-illumination`。公农历互查按东八区民用日对照两份历表，范围以公历 1901 至 2100 年为准。');
        lines.push('');
        lines.push('```json');
        lines.push(JSON.stringify(calendarExamples, null, 2));
        lines.push('```');
        lines.push('');
      }
    }
  }

  lines.push('---');
  lines.push('');
  lines.push('## 四、可运行客户端代码范例（零外部依赖）');
  lines.push('');
  lines.push('### Node.js (22.15.0+，原生 `fetch`)');
  lines.push('');
  lines.push('```javascript');
  lines.push(`const BASE_URL = process.env.MINGYU_BASE_URL || '${origin || LOCAL_API_ORIGIN}';`);
  lines.push(`const ACCESS_TOKEN = ''; // 若服务端启用了 ACCESS_TOKEN 请填写`);
  lines.push('');
  lines.push('async function postApi(path, body) {');
  lines.push('  const res = await fetch(`${BASE_URL}${path}`, {');
  lines.push("    method: 'POST', redirect: 'error',");
  lines.push('    headers: {');
  lines.push("      'content-type': 'application/json',");
  lines.push("      ...(ACCESS_TOKEN ? { authorization: `Bearer ${ACCESS_TOKEN}` } : {}),");
  lines.push('    },');
  lines.push('    body: JSON.stringify(body),');
  lines.push('  });');
  lines.push('  const data = await res.json();');
  lines.push('  if (!res.ok) throw new Error(`HTTP ${res.status}: ${JSON.stringify(data.error)}`);');
  lines.push('  return data;');
  lines.push('}');
  lines.push('');
  lines.push("// 1. 首次排盘/抽牌（推荐传入 responseMode: 'compact' 节省上下文与流量）");
  lines.push("const first = await postApi('/api/calculate', {");
  lines.push("  method: 'tarot',");
  lines.push("  input: { question: '近期工作应注意什么？', tarot: { spread: 'three' } },");
  lines.push("  responseMode: 'compact',");
  lines.push('});');
  lines.push('console.log(first.prompt.text);');
  lines.push('');
  lines.push('// 2. 原盘追问（直接复用 repromptToken，不重新抽牌，也无需回传大体积 data）');
  lines.push("const followup = await postApi('/api/prompt', {");
  lines.push('  repromptToken: first.repromptToken,');
  lines.push("  question: '针对这组牌，接下来可以如何行动？',");
  lines.push('});');
  lines.push('console.log(followup.prompt.text);');
  lines.push('```');
  lines.push('');
  lines.push('### Python (3.9+，标准库 `urllib`)');
  lines.push('');
  lines.push('```python');
  lines.push(pythonClientExample(origin || LOCAL_API_ORIGIN));
  lines.push('```');
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## 五、远程 MCP 与工作流平台对接指引');
  lines.push('');
  lines.push('- **AI Agent 远程 MCP（强烈推荐极简路由模式）**：');
  lines.push(`  - 端点地址：\`${origin}/mcp?mode=router\`（Streamable HTTP）`);
  lines.push('  - 该模式仅暴露 4 个工具：`list_methods`、`get_method_schema`、`calculate`（默认 `compact` 并返 `repromptToken`）、`reprompt`。');
  lines.push(`  - 全量兼容端点：\`${origin}/mcp\`（直接注册全部方法名与 \`reprompt\` / \`prompt_catalog\`）。`);
  lines.push(`- **Dify / Coze / FastGPT / n8n 工作流导入**：直接填入 \`${origin}/openapi.json\` 导入标准 OpenAPI 3.1 规范。`);
  lines.push('');

  return lines.join('\n');
}
