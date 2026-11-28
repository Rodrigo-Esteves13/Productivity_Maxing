import { Fragment, type ReactNode } from 'react';

// For translated texts with rich parts (bold, link): the dictionary
// stores "... {email} ..." and here each {name} is replaced by the given React node.
// A placeholder with no matching node stays literal, as in t().
export function fillNodes(template: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/g).map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    const node = m ? nodes[m[1]] : undefined;
    return <Fragment key={i}>{m && node !== undefined ? node : part}</Fragment>;
  });
}
