import sanitizeHtml from "sanitize-html";

const PLAIN_TEXT_SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [],
  allowedAttributes: {},
};

/** Fast plain-text sanitization that avoids HTML tokenizer overhead on non-markup strings. */
export function sanitizeMessageText(input: string): string {
  if (!/[<>]/.test(input)) {
    return input;
  }
  return sanitizeHtml(input, PLAIN_TEXT_SANITIZE_OPTIONS);
}
