# Framer option

`BunnyPortfolio.tsx` is a single-page Framer code component in the same black and
gold style. It is a simpler version of the website: the dashboard, uploads and
email stay on your Netlify site, which you must deploy first.

1. In Framer open **Assets → Code → New code file**, name it `BunnyPortfolio`,
   replace its contents with this file and save.
2. Drag the component onto your page and set its width to fill.
3. In the right panel enter:
   - **Netlify URL**: your deployed site, e.g. `https://bunny-edits.netlify.app`
   - **Supabase URL** and **Public key** (anon / publishable, never the secret key)
   - **Cloud name** from Cloudinary
4. In Netlify add the environment variable `ALLOWED_ORIGINS` with your Framer
   addresses, comma separated, then redeploy. Example:
   `https://bunny.framer.website,https://www.yourdomain.com`
   If the form is blocked in Framer's preview, add the preview address shown in
   the browser console too.
5. Publish the Framer page and send a test enquiry.

Playback in this component uses adaptive HLS in Safari and optimised MP4
elsewhere. The Netlify website has the full player with adaptive streaming and a
quality menu in all modern browsers.

This file has been type-checked, but it has not been run inside Framer.
