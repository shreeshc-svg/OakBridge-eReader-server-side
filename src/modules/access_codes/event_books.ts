/**
 * Events on oakbridge.in that come with an eBook.
 *
 * The calling system sends an event_key, never a book id, so a book can be
 * swapped here without a change on their side.
 */
export interface EventBook {
     book_id: string;
     /** Last date to redeem, YYYY-MM-DD. */
     expires_at: string;
     label: string;
     batch: string;
}

export const EVENT_BOOKS: Record<string, EventBook> = {
     'dpdp-lab-feb-2027': {
          book_id: '190d3abc-a62a-4477-8199-cb4bb1842eb0',
          expires_at: '2027-03-31',
          label: 'DPDP Readiness Lab, 5 February 2027',
          batch: 'DPDP-LAB-FEB27',
     },
};

export const get_event_book = (key: string): EventBook | null =>
     EVENT_BOOKS[String(key || '').trim().toLowerCase()] || null;
