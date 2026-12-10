export function toLivePostType(type: string) { return type === "SCORE" ? "RATING" : type === "QA" ? "QNA" : type; }
export function fromLivePostType(type: string) { return type === "RATING" ? "SCORE" : type === "QNA" ? "QA" : type; }
