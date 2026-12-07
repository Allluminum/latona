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
    CREA: 'crea',
    EX: 'ex',             // pro (x ex lista) — «из»
    FRANGE: 'frange',     // break — «сломай»
    PERGE: 'perge',       // continue — «продолжай»
    CONARE: 'conare',     // try — «попытайся»
    CAPE: 'cape',         // catch — «лови»
    DENIQUE: 'denique',   // finally — «наконец»
    IACE: 'iace',         // throw — «брось»
    GENUS: 'genus',       // class — «род»
    IPSE: 'ipse',         // this — «сам»
    SUPERIOR: 'superior', // super — «высший»
    EST: 'est',           // instanceof — «есть»: x est Canis
    ELIGE: 'elige',       // сопоставление с образцом — «выбери»
    CASUS: 'casus'        // ветка elige — «случай»
} as const;

/** Образец «что угодно» в elige: casus _ => ... */
export const WILDCARD = '_';

/** Имя метода-конструктора в genus (контекстное, не ключевое слово). */
export const CONSTRUCTOR_NAME = 'initium'; // «начало»
/** Модификатор статического метода в genus (контекстный): communis creo() { ... } → static creo() { ... } */
export const STATIC_MODIFIER = 'communis'; // «общий»

export const KEYWORD_SET = new Set(Object.values(KEYWORDS));

export const LITERAL_KEYWORDS = new Set([KEYWORDS.VERUM, KEYWORDS.FALSUM, KEYWORDS.NIHIL]);

export const MULTI_OPERATORS = ['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '=>'] as const;
export const SINGLE_OPERATORS = '+-*/%<>!|=&?' as const;

/** Операторы присваивания: = и составные (x += 1 ≡ x = x + 1). */
export const ASSIGN_OPERATORS: ReadonlySet<string> = new Set(['=', '+=', '-=', '*=', '/=', '%=']);
export const ARROW = '=>' as const;
export const QUESTION = '?' as const;
export const PUNCTUATION = '(){}[];,.:' as const;

export const WHITESPACE = ' \t\r\n' as const;
export const NEWLINE = '\n' as const;
export const SLASH = '/' as const;
export const STAR = '*' as const;
export const DOUBLE_QUOTE = '"' as const;
export const SINGLE_QUOTE = "'" as const;
export const DOT = '.' as const;
export const BACKSLASH = '\\' as const;

/** Однобуквенные escape-последовательности в строках (после обратного слэша). */
export const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
    n: '\n',
    t: '\t',
    r: '\r',
    '0': '\0',
    '\\': '\\',
    '"': '"',
    "'": "'",
    $: '$' // \${ — буквальный «${», а не подстановка
};

export const ASSIGN = '=' as const;
export const OPEN_PAREN = '(' as const;
export const CLOSE_PAREN = ')' as const;
export const OPEN_BRACE = '{' as const;
export const CLOSE_BRACE = '}' as const;
export const COMMA = ',' as const;
export const SEMICOLON = ';' as const;
export const COLON = ':' as const;
export const OPEN_BRACKET = '[' as const;
export const CLOSE_BRACKET = ']' as const;

/** Встроенные «классы» для crea. */
export const CLASS_RES = 'Res' as const;       // лат. «вещь» → объект
export const CLASS_SERIES = 'Series' as const; // лат. «ряд» → массив

/** Встроенные типы для аннотаций (Series<T> и имена genus — тоже типы). */
export const TYPE_NUMERUS = 'Numerus';  // число
export const TYPE_TEXTUS = 'Textus';    // строка
export const TYPE_LOGICUM = 'Logicum';  // verum / falsum
export const TYPE_NIHIL = 'Nihil';      // nihil
export const TYPE_QUODVIS = 'Quodvis';  // «что угодно» — проверки отключены
export const TYPE_FUNCTIO = 'Functio';  // любая функция; Functio(A, B): R — с сигнатурой