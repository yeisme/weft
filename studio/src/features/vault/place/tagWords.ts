/** Set by Weft from what the file already shows: its language, its site. They can be searched for, but nobody files by them. */
const FROM_THE_FILE = /^(lang|site|fmt|mime):/

export const isOwnTag = (label: string) => !FROM_THE_FILE.test(label)
