import { useEffect } from 'react';

const APP_NAME = 'Productivity Maxing';

// Sets the browser tab title for the current page.
// Usage: useDocumentTitle('Dashboard') -> tab becomes "Dashboard · Productivity Maxing"
// Without argument -> tab is just "Productivity Maxing" (used in Login/Register).
export default function useDocumentTitle(pageTitle?: string) {
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} · ${APP_NAME}` : APP_NAME;
  }, [pageTitle]);
}