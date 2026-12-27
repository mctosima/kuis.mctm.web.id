import { createContext } from 'react';

/** Whether the page is hidden now, because it is not known that its teacher is still logged in: see Login. */
export const Hidden = createContext(false);
