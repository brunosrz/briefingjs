export interface Token { name: string; value: string; mode: "light"|"dark"; origin: "project"|"library"|"literal"; used: boolean }
export function saneTokens(tokens: Token[]): Token[] { return tokens.filter(t=>t.origin==="project"); }
