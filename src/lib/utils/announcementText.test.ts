import { describe, expect, it } from 'vitest';
import { announcementSpans, announcementText } from './announcementText';

describe('announcement links', () => {
  it('keeps inline links in reading order and decodes their destination', () => {
    const html = '<p>Visit <a title="Details >" href="https://example.com/?a=1&amp;b=2"><strong>our page</strong></a> today.</p>';
    expect(announcementSpans(html)).toEqual([
      { text: 'Visit ' }, { text: 'our page', url: 'https://example.com/?a=1&b=2' }, { text: ' today.' },
    ]);
    expect(announcementText(html)).toBe('Visit our page today.');
  });

  it('keeps unsafe or missing destinations as readable text', () => {
    const html = '<a href="java&#x73;cript:alert(1)">one</a> <a href="https://user@example.com">two</a> <a title="href=https://example.com">three</a>';
    expect(announcementSpans(html)).toEqual([
      { text: 'one' }, { text: ' ' }, { text: 'two' }, { text: ' ' }, { text: 'three' },
    ]);
  });

  it('keeps line breaks, escaped text, and legacy HTTP links', () => {
    expect(announcementSpans("<p>One &lt; two</p><a href='http://example.com'>Details</a>")).toEqual([
      { text: 'One < two\n' }, { text: 'Details', url: 'http://example.com/' },
    ]);
  });
});
