import type { KeyboardEvent } from 'react';

export function handleSearchResultEnter(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const results = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[data-search-result]:enabled');
  if (!results?.length) return false;
  event.preventDefault();
  if (!event.repeat) {
    if (results.length === 1) results[0].click();
    else results[0].focus();
  }
  return true;
}

export function preventRepeatedSearchResultEnter(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key === 'Enter' && event.repeat) event.preventDefault();
}
