/**
 * Lets a post title travel from its card to the article heading. The renderer gives the
 * article's h1 the same name (see scripts/render-notebooks.mjs).
 */
export const titleTransition = (href: string) => {
  const slug = href.match(/^\/posts\/([\w-]+)\/$/)?.[1];
  return slug ? `view-transition-name: post-title-${slug}` : undefined;
};
