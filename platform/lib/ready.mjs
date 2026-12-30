/** 就绪判据：web-app 打印 `dsh web: <url>?token=...`（其余 `dsh web:` 行是噪声） */
export function parseReadyLine(text) {
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^dsh web:\s*(https?:\/\/\S+)\s*$/.exec(line.trim());
    if (!match) continue;
    let url;
    try {
      url = new URL(match[1]);
    } catch {
      continue;
    }
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    return {
      url: url.href,
      origin: url.origin,
      port,
      token: url.searchParams.get('token') ?? undefined,
    };
  }
  return undefined;
}

/** 流式就绪监视：只扫描完整行，半行留到下个 chunk */
export function createReadyWatcher() {
  let buffer = '';
  let ready;
  return {
    push(chunk) {
      if (ready) return ready;
      buffer += String(chunk);
      const lastBreak = buffer.lastIndexOf('\n');
      if (lastBreak < 0) return undefined;
      const complete = buffer.slice(0, lastBreak);
      buffer = buffer.slice(lastBreak + 1);
      ready = parseReadyLine(complete);
      return ready;
    },
    ready() {
      return ready;
    },
  };
}