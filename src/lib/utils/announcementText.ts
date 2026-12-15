const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', apos: "'" };

function decodeEntities(value: string) {
  return value.replace(/&([a-z]+|#\d+|#x[\da-f]+);/gi, (entity, name: string) => {
    if (!name.startsWith('#')) return entities[name] ?? entity;
    const hex = name[1].toLowerCase() === 'x';
    const number = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return number > 0 && number <= 0x10ffff && (number < 0xd800 || number > 0xdfff)
      ? String.fromCodePoint(number) : entity;
  });
}

function plainText(value: string) {
  return value.replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<(?:"[^"]*"|'[^']*'|[^"'<>])*>/g, '');
}

export function announcementText(value: string) {
  return decodeEntities(plainText(value)).trim();
}

type AnnouncementSpan = { text: string; url?: string };

function linkDestination(attributes: string): string | undefined {
  const attributePattern = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const [, name, doubleQuoted, singleQuoted, bare] of Array.from(attributes.matchAll(attributePattern))) {
    if (name.toLowerCase() !== 'href') continue;
    const href = decodeEntities(doubleQuoted ?? singleQuoted ?? bare ?? '').trim();
    try {
      const url = new URL(href);
      if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href;
    } catch {
      return undefined;
    }
    return undefined;
  }
}

export function announcementSpans(value: string): AnnouncementSpan[] {
  const spans: AnnouncementSpan[] = [];
  const anchors = /<a\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>([\s\S]*?)<\/a\s*>/gi;
  let offset = 0;
  for (const match of Array.from(value.matchAll(anchors))) {
    spans.push({ text: decodeEntities(plainText(value.slice(offset, match.index))) });
    const label = decodeEntities(plainText(match[2]));
    const url = linkDestination(match[1]);
    spans.push({ text: label || url || '', ...(url && { url }) });
    offset = match.index + match[0].length;
  }
  spans.push({ text: decodeEntities(plainText(value.slice(offset))) });
  const content = spans.filter(span => span.text);
  if (content.length) {
    content[0].text = content[0].text.trimStart();
    const last = content[content.length - 1];
    last.text = last.text.trimEnd();
  }
  return content.filter(span => span.text);
}
