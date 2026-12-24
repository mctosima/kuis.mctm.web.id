/** Where the Go server is. In a release it has its own address; otherwise it also serves this page. */
export const apiOrigin: string = import.meta.env.VITE_API_ORIGIN || location.origin;
