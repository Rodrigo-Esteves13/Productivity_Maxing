import type { ChangeProposal } from '../types/models';

// What an editor proposal changes compared with the current draft.
export function proposalChanges(payload: ChangeProposal['payload'], currentTitle: string, currentText: string) {
  const { title, textContent } = payload;
  const delta = textContent !== undefined ? textContent.length - currentText.length : 0;
  return {
    titleChanged: title !== undefined && title !== currentTitle,
    textChanged: textContent !== undefined && textContent !== currentText,
    // Difference in characters, signed.
    delta: `${delta >= 0 ? '+' : ''}${delta}`,
  };
}
