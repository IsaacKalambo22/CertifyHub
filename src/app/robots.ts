import type { MetadataRoute } from "next";

/** The public homepage is indexable; application and API routes are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/portal", "/api", "/dashboard", "/forbidden"] },
  };
}
