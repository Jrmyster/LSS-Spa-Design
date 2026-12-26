import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { readContent, validateContent } from "../../scripts/validate-site-content.mjs";

export function editableContentPlugin(preview: boolean): Plugin {
  return {
    name: "lss-editable-content",
    buildStart() { validateContent(); },
    transformIndexHtml(html) {
      const business = readContent("business");
      html = html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g, (whole, start, json, end) => {
        const data = JSON.parse(json);
        if (data["@id"] !== "https://lssspawellness.com/#business") return whole;
        data.telephone = business.phone;
        data.email = business.email;
        const services = readContent("services");
        for (const offer of data.hasOfferCatalog?.itemListElement ?? []) {
          const service = services.facials.find(item => item.name === offer.itemOffered?.name);
          if (service) {
            offer.itemOffered.description = `${service.description}, ${service.price}`;
          }
        }
        data.openingHoursSpecification = business.hours.filter(row => !row.closed).map(row => ({
          "@type": "OpeningHoursSpecification", dayOfWeek: row.day, opens: row.opens, closes: row.closes,
        }));
        return start + JSON.stringify(data, null, 2).replace(/</g, "\\u003c") + end;
      });
      if (preview) {
        // Isolate QA traffic; the production Google tag stays in its existing source location.
        html = html.replace(/<script\b[^>]*src="https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-TXTHJNS8ZD"[^>]*><\/script>\s*<script>[\s\S]*?<\/script>/, "");
        html = html.replace("</head>", '<meta name="robots" content="noindex, nofollow" /></head>');
      }
      return html;
    },
    writeBundle(options) {
      if (preview && options.dir) {
        fs.writeFileSync(path.join(options.dir, "robots.txt"), "User-agent: *\nDisallow: /\n");
        fs.writeFileSync(path.join(options.dir, "_headers"), "/*\n  X-Robots-Tag: noindex, nofollow\n");
      }
    },
  };
}
