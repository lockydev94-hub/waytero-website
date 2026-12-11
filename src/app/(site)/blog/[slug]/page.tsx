import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import BlogPostPage from "./blog-post";
import { publicBlogService } from "@/services/publicBlog";
import {
  STATIC_SEO,
  absoluteImage,
  appUrl,
  toMetadata,
  type SeoContent,
} from "@/services/seoService";
import JsonLd, {
  breadcrumbList,
  webPageSchema,
} from "@/components/sections/JsonLd";

// ── Page-level SEO (SSR) — DB-driven with static fallback ────────────────
// Uses the blog post's own seo_title/seo_description/seo_keywords (admin →
// Blog editor). Falls back to the post title/excerpt and finally the static
// blog hub defaults.
async function seoForPost(slug: string): Promise<SeoContent> {
  const fallback = STATIC_SEO.blog;
  try {
    const post = await publicBlogService.getPost(slug);
    if (!post) return fallback;
    return {
      title: post.seo_title?.trim() || post.title,
      description:
        post.seo_description?.trim() ||
        post.excerpt?.slice(0, 320) ||
        fallback.description,
      keywords: post.seo_keywords
        ? post.seo_keywords.split(",").map((k) => k.trim()).filter(Boolean)
        : [...fallback.keywords, post.title],
      image: post.featured_image_url ?? "/og-image.png",
    };
  } catch {
    return fallback;
  }
}

// ── SSR content ──────────────────────────────────────────────────────────
// Published slugs are prerendered at build time (ISR revalidates the fetches
// every 60s); unknown slugs render on demand and return a real 404 instead
// of an indexable "Article not found" soft-404. The server-fetched post is
// passed into the client component so title, body and JSON-LD are all in
// the initial HTML — crawlers never depend on the client-side fetch.
export async function generateStaticParams() {
  const res = await publicBlogService.listPosts({ page: 1, per_page: 50 });
  return (res?.data ?? []).map((p) => ({ slug: p.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const seo = await seoForPost(slug);
  return toMetadata(seo, `/blog/${slug}`);
}

export default async function BlogPostDetailsPage({ params }: Props) {
  const { slug } = await params;
  const post = await publicBlogService.getPost(slug);
  if (!post) notFound();

  // Article + WebPage + BreadcrumbList. Without these the post was the one
  // content page on the site with no page-level entity at all, so Google saw
  // an orphan document that only inherited the root Organization graph.
  const path = `/blog/${post.slug}`;
  const url = `${appUrl()}${path}`;
  const description =
    post.seo_description?.trim() ||
    post.excerpt?.slice(0, 320) ||
    `${post.title} — an Odisha travel guide from the WayTero team.`;
  const image = absoluteImage(post.featured_image_url);
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${url}#article`,
    headline: post.title,
    description,
    url,
    mainEntityOfPage: { "@id": `${url}#webpage` },
    image: [image],
    inLanguage: "en-IN",
    ...(post.author_name
      ? { author: { "@type": "Person", name: post.author_name } }
      : { author: { "@id": `${appUrl()}/#organization` } }),
    publisher: { "@id": `${appUrl()}/#organization` },
    ...(post.published_at ? { datePublished: post.published_at } : {}),
    ...(post.updated_at ? { dateModified: post.updated_at } : {}),
  };

  return (
    <>
      <JsonLd data={webPageSchema({ name: post.title, description, path, image, type: "WebPage" })} />
      <JsonLd data={article} />
      <JsonLd
        data={breadcrumbList([
          { name: "Home", path: "/" },
          { name: "Blog", path: "/blog" },
          { name: post.title, path },
        ])}
      />
      <Suspense fallback={null}>
        <BlogPostPage initialPost={post} />
      </Suspense>
    </>
  );
}
