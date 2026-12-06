import {Marked, Renderer} from 'marked';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const renderer = new Renderer();
// Model text cannot create a navigation target or load a subresource. Result
// actions use checked Tafelraum identities outside the Markdown message.
renderer.html = ({text}) => escape(text);
renderer.image = ({text}) => escape(text);
renderer.link = function ({tokens}) { return this.parser.parseInline(tokens); };
const markdown = new Marked({renderer, gfm: true});

export function chatMarkdown(text: string) {
  return markdown.parse(text, {async: false});
}
