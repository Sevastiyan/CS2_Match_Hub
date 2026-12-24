import { navigateTo } from '@devvit/web/client';

if (window.parent !== window) {
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (link && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      navigateTo(link.href);
    }
  });
}
