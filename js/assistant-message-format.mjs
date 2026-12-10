const STICKER_PATTERN = /:(hello|hooray|ok|oops|question|eat):/g;
const MARKDOWN_PATTERN = /\*\*([\s\S]+?)\*\*|~~([\s\S]+?)~~|`([^`\n]+)`|\*([^*\n]+)\*/g;

export function splitAssistantReply(text) {
    const segments = [];
    let cursor = 0;
    for (const match of String(text).matchAll(STICKER_PATTERN)) {
        const precedingText = String(text).slice(cursor, match.index).trim();
        if (precedingText) segments.push({ type: 'text', text: precedingText });
        segments.push({ type: 'sticker', code: match[0] });
        cursor = match.index + match[0].length;
    }

    const trailingText = String(text).slice(cursor).trim();
    if (trailingText) segments.push({ type: 'text', text: trailingText });
    if (!segments.length) return [{ type: 'text', text: String(text) }];
    return segments;
}

export function parseAssistantInlineMarkdown(text) {
    const tokens = [];
    let cursor = 0;
    for (const match of String(text).matchAll(MARKDOWN_PATTERN)) {
        if (match.index > cursor) tokens.push({ type: 'text', text: String(text).slice(cursor, match.index) });
        const [fullMatch, bold, strike, code, italic] = match;
        const content = bold || strike || code || italic;
        const type = bold ? 'bold' : strike ? 'strike' : code ? 'code' : 'italic';
        tokens.push({ type, text: content });
        cursor = match.index + fullMatch.length;
    }

    if (cursor < String(text).length || !tokens.length) {
        tokens.push({ type: 'text', text: String(text).slice(cursor) });
    }
    return tokens;
}
