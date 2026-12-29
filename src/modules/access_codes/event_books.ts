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

const LAB_FEB_2027 = {
     expires_at: '2027-03-31',
     label: 'DPDP Readiness Lab, 5 February 2027',
};

export const EVENT_BOOKS: Record<string, EventBook> = {
     // Who Controls Your Mind? - Puneet Bhasin - ISBN 978-81-69999-13-7
     'dpdp-lab-feb-2027-mind': {
          ...LAB_FEB_2027,
          book_id: '190d3abc-a62a-4477-8199-cb4bb1842eb0',
          batch: 'DPDP-LAB-FEB27-MIND',
     },

     // A Treatise and Commentary on DPDP Act, 2023 - Dr K K Khandelwal &
     // Apoorva Kumar Singh - ISBN 9789389176803
     'dpdp-lab-feb-2027-treatise': {
          ...LAB_FEB_2027,
          book_id: 'f8ee0e55-39a5-4208-990f-038149e50494',
          batch: 'DPDP-LAB-FEB27-TREATISE',
     },

     // Practical Guide to DPDP Act, 2023 - Law and Compliance, 2nd edition
     // Puneet Bhasin - ISBN 978-81-69999-09-0 - 266pp
     // Confirmed by Shreesh, 29 December 2026, over the other listing with
     // the same title (d09a64ac..., ISBN 9789395764889, 228pp).
     'dpdp-lab-feb-2027-guide': {
          ...LAB_FEB_2027,
          book_id: '20cd1d0b-ab96-47db-917a-a5e1839d62fe',
          batch: 'DPDP-LAB-FEB27-GUIDE',
     },

     // Kept so the first integration test still resolves.
     'dpdp-lab-feb-2027': {
          ...LAB_FEB_2027,
          book_id: '190d3abc-a62a-4477-8199-cb4bb1842eb0',
          batch: 'DPDP-LAB-FEB27-MIND',
     },
};

export const get_event_book = (key: string): EventBook | null =>
     EVENT_BOOKS[String(key || '').trim().toLowerCase()] || null;

export const list_event_keys = (): string[] => Object.keys(EVENT_BOOKS);
