/** The router every page gets in tests: it only records where it was sent. */
export const router = {
  pathname: "/",
  visited: [],
  push(url) {
    router.visited.push(url);
  },
  replace(url) {
    router.visited.push(url);
  },
  refresh() {},
  back() {},
  prefetch() {},
};

/** Puts the router back on `pathname` with no visits. Runs before every test. */
export function resetRouter(pathname = "/") {
  router.pathname = pathname;
  router.visited = [];
}
