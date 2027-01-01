// Prettier, for web files. It is only loaded the first time one of them is tidied.
import { format } from 'prettier/standalone';
import * as babel from 'prettier/plugins/babel';
import * as estree from 'prettier/plugins/estree';
import * as html from 'prettier/plugins/html';
import * as markdown from 'prettier/plugins/markdown';
import * as postcss from 'prettier/plugins/postcss';
import * as typescript from 'prettier/plugins/typescript';
const parser = { js: 'babel', mjs: 'babel', cjs: 'babel', jsx: 'babel', ts: 'typescript', tsx: 'typescript', css: 'css', html: 'html', htm: 'html', json: 'json', md: 'markdown' };
const many = (t, c) => t.split(c).length;
export const pretty = (ext, text) => format(text, { parser: parser[ext], plugins: [babel, estree, html, markdown, postcss, typescript], singleQuote: many(text, "'") > many(text, '"') });
