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

     // PENDING - 'dpdp-lab-feb-2027-guide'
     //
     // Two live listings match "Practical Guide to DPDP Act, 2023", both by
     // Puneet Bhasin, and picking the wrong one hands attendees a book they
     // did not buy. Until one is confirmed this key is deliberately absent,
     // so a call for it fails loudly with 422 rather than quietly granting
     // the wrong book:
     //   20cd1d0b-ab96-47db-917a-a5e1839d62fe  INR 830  266pp  978-81-69999-09-0
     //   d09a64ac-65ae-44de-a230-67b491b35aa3  INR 550  228pp  9789395764889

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
