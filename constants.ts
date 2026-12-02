export const KEYWORDS = {
    VARIA: 'varia',
    CONSTANS: 'constans',
    FUNCTIO: 'functio',
    SI: 'si',
    ALIAS: 'alias',
    DUM: 'dum',
    PRO: 'pro',
    REDDO: 'reddo',
    VERUM: 'verum',
    FALSUM: 'falsum',
    NIHIL: 'nihil',
    SCRIBE: 'scribe',
    CREA: 'crea'
} as const;

export const KEYWORD_SET = new Set(Object.values(KEYWORDS));

export const LITERAL_KEYWORDS = new Set([KEYWORDS.VERUM, KEYWORDS.FALSUM, KEYWORDS.NIHIL]);

export const MULTI_OPERATORS = ['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '=>', '->'] as const;
export const SINGLE_OPERATORS = '+-*/%<>!|=&' as const;
export const PUNCTUATION = '(){}[];,.:' as const;

export const WHITESPACE = ' \t\r\n' as const;
export const NEWLINE = '\n' as const;
export const SLASH = '/' as const;
export const STAR = '*' as const;
export const DOUBLE_QUOTE = '"' as const;
export const SINGLE_QUOTE = "'" as const;
export const DOT = '.' as const;

export const ASSIGN = '=' as const;
export const OPEN_PAREN = '(' as const;
export const CLOSE_PAREN = ')' as const;
export const OPEN_BRACE = '{' as const;
export const CLOSE_BRACE = '}' as const;
export const COMMA = ',' as const;
export const SEMICOLON = ';' as const;