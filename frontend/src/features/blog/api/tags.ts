/** Cache tags for the blog's cached (ISR) data. */
export const blogTags = {
  all: "blog",
  post: (id: string) => `blog:post:${id}`,
  author: (id: string) => `blog:author:${id}`,
};
