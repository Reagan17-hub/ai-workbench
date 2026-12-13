export interface ChampionStatus {
  today: string;
  yesterday: string;
  myLatestDate: string | null;
  featured: {
    date: string;
    name: string;
    isMine: boolean;
    quote: string | null;
    inherited: boolean;
  } | null;
}

export interface ChampionQuote {
  date: string;
  quote: string | null;
  inheritedQuote: string | null;
}

export const MAX_QUOTE_LENGTH = 50;

export function normalizeQuote(quote: string) {
  return quote.trim().replace(/\s+/gu, " ");
}

export function quoteLength(quote: string) {
  return Array.from(quote).length;
}
