/**
 * wikiCodeLanguages.ts — Supported code & diagram fence identifiers for Wiki editor hints.
 *
 * Kept separate from `codeHighlight.ts` so hint UIs do not pull `prismjs` and 33 grammars.
 */
export const wikiCodeLanguages: string[] = [
  // Built-in diagram & math engines
  'mermaid', 'plantuml', 'echarts', 'flowchart', 'markmap', 'mindmap', 'graphviz', 'math',
  // Common programming languages
  'javascript', 'typescript', 'python', 'java', 'c', 'cpp', 'csharp', 'go', 'rust', 'sql',
  // Popular scripting, web, system & mobile languages
  'html', 'css', 'json', 'yaml', 'bash', 'shell', 'powershell',
  'php', 'ruby', 'kotlin', 'swift', 'scala', 'dart', 'r', 'lua', 'perl', 'matlab',
  // Config, markup & documentation
  'toml', 'ini', 'xml', 'scss', 'markdown', 'dockerfile', 'diff', 'graphql',
  // Additional diagram & format engines
  'latex', 'wavedrom', 'smiles', 'abc',
  // Common short aliases
  'js', 'ts', 'jsx', 'tsx', 'py', 'c++', 'cs', 'c#', 'golang', 'rs', 'sh', 'ps1', 'yml', 'md', 'docker',
];
