// BUNNY portfolio as a Framer code component.
// In Framer: Assets > Code > New code file, paste this whole file, then drag
// "BunnyPortfolio" onto the canvas and fill in the properties on the right.
// It shows the same projects as your website and sends enquiries to it.
import * as React from "react"
import { addPropertyControls, ControlType } from "framer"

const GOLD = "#d4af5f"
const LINE = "#2e281d"
const MUTED = "#a89f8c"
const SERIF = "'Bodoni Moda', Didot, Georgia, serif"
const EMAIL = "esampallybunny083@gmail.com"
const INSTAGRAM = "https://www.instagram.com/nyx_.033/"
const YOUTUBE = "https://youtube.com/@bunny033-3?si=bOBXC3xKT7rcDUZF"
// Keep in step with public/js/validate.js
const SERVICES = [
    "Short-form editing (Reels / Shorts)",
    "Long-form editing (YouTube)",
    "Color grading",
    "Transitions and motion",
    "Visual effects (VFX)",
    "Cinematic edit",
    "Automotive edit",
    "Other",
]

type Category = { id: string; name: string }
type Video = {
    id: string
    title: string
    description: string
    category_id: string
    source_type: "upload" | "youtube"
    youtube_id: string | null
    cloudinary_public_id: string | null
    cloudinary_version: number | null
    width: number | null
    height: number | null
    thumbnail_url: string | null
    is_showreel: boolean
}
type Props = {
    siteUrl: string
    supabaseUrl: string
    supabaseKey: string
    cloudName: string
    style?: React.CSSProperties
}

function media(cloud: string, v: Video) {
    const base = `https://res.cloudinary.com/${cloud}/video/upload`
    const id = `${v.cloudinary_version ? `v${v.cloudinary_version}/` : ""}${v.cloudinary_public_id}`
    const profile =
        Math.min(v.width || 0, v.height || 0) > 1080 ? "sp_auto:maxres_2160p" : "sp_auto"
    return {
        hls: `${base}/${profile}/${id}.m3u8`,
        mp4: `${base}/c_limit,h_1920,w_1920/q_auto,vc_h264/${id}.mp4`,
        poster: `${base}/so_auto/c_limit,h_1280,w_1280/q_auto/${id}.jpg`,
    }
}

const thumbnail = (cloud: string, v: Video) =>
    v.thumbnail_url ||
    (v.youtube_id
        ? `https://i.ytimg.com/vi/${v.youtube_id}/hqdefault.jpg`
        : media(cloud, v).poster)

const button = (active = false): React.CSSProperties => ({
    padding: "10px 18px",
    borderRadius: 999,
    border: `1px solid ${active ? GOLD : LINE}`,
    background: active ? GOLD : "transparent",
    color: active ? "#171106" : "#f3ecdd",
    font: "600 14px Manrope, sans-serif",
    cursor: "pointer",
    textDecoration: "none",
    display: "inline-block",
})

const input: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: 12,
    background: "#0a0908",
    color: "#f3ecdd",
    border: `1px solid ${LINE}`,
    borderRadius: 4,
    font: "16px Manrope, sans-serif",
}

const frame: React.CSSProperties = {
    width: "100%",
    aspectRatio: "16 / 9",
    border: 0,
    background: "#000",
}

function Embed({ id, title }: { id: string; title: string }) {
    return (
        <iframe
            style={frame}
            title={title}
            src={`https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1`}
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            allowFullScreen
        />
    )
}

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function BunnyPortfolio({ siteUrl, supabaseUrl, supabaseKey, cloudName, style }: Props) {
    const [categories, setCategories] = React.useState<Category[]>([])
    const [videos, setVideos] = React.useState<Video[]>([])
    const [active, setActive] = React.useState("all")
    const [playing, setPlaying] = React.useState<Video | null>(null)
    const [note, setNote] = React.useState("")
    const [message, setMessage] = React.useState("")
    const [sending, setSending] = React.useState(false)
    const player = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
        if (!supabaseUrl || !supabaseKey) {
            setNote("Add your Supabase URL and public key in the component properties.")
            return
        }
        const get = async (path: string) => {
            const r = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/${path}`, {
                headers: { apikey: supabaseKey },
            })
            if (!r.ok) throw new Error(String(r.status))
            return r.json()
        }
        setNote("Loading projects…")
        Promise.all([
            get("categories?select=id,name&order=sort_order.asc"),
            get(
                "videos?select=id,title,description,category_id,source_type,youtube_id,cloudinary_public_id,cloudinary_version,width,height,thumbnail_url,is_showreel&is_published=eq.true&order=created_at.desc"
            ),
        ])
            .then(([c, v]) => {
                setCategories(c)
                setVideos(v)
                setNote("")
            })
            .catch(() => setNote("Projects could not be loaded right now."))
    }, [supabaseUrl, supabaseKey])

    React.useEffect(() => {
        player.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    }, [playing])

    async function send(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const form = event.currentTarget
        setSending(true)
        setMessage("")
        try {
            const response = await fetch(`${siteUrl.replace(/\/+$/, "")}/api/enquiry`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(Object.fromEntries(new FormData(form) as any)),
            })
            const result = await response.json().catch(() => ({}))
            if (!response.ok) {
                const fields = Object.values(result.fields || {}).join(" ")
                throw new Error(fields || result.error || "Your enquiry could not be sent.")
            }
            form.reset()
            setMessage("Enquiry sent. Thank you — I will get back to you soon.")
        } catch (error) {
            const reason = error instanceof TypeError ? "Your enquiry could not be sent." : (error as Error).message
            setMessage(`${reason} You can also email ${EMAIL}.`)
        } finally {
            setSending(false)
        }
    }

    const reel = videos.find((v) => v.is_showreel)
    const shown = active === "all" ? videos : videos.filter((v) => v.category_id === active)
    const heading: React.CSSProperties = { font: `500 40px ${SERIF}`, margin: "64px 0 20px" }

    return (
        <div
            style={{
                ...style,
                width: "100%",
                background: "#0a0908",
                color: "#f3ecdd",
                font: "16px/1.65 Manrope, sans-serif",
            }}
        >
            <style>{`@import url('https://fonts.googleapis.com/css2?family=Bodoni+Moda:wght@400;500;700&family=Manrope:wght@400;600&display=swap');`}</style>
            <div style={{ maxWidth: 1100, margin: "0 auto", padding: "56px 20px" }}>
                <h1 style={{ font: `700 clamp(64px, 14vw, 160px)/1 ${SERIF}`, color: GOLD, margin: 0 }}>BUNNY</h1>
                <p style={{ font: `400 28px/1.3 ${SERIF}`, margin: "16px 0" }}>Cuts with rhythm. Colour with intent.</p>
                <p style={{ color: MUTED, maxWidth: 560 }}>
                    I edit short-form and long-form video in DaVinci Resolve — Reels, YouTube videos, cinematic and automotive edits.
                </p>

                <h2 style={heading}>Showreel</h2>
                {!reel ? (
                    <p style={{ ...frame, display: "grid", placeItems: "center", color: MUTED }}>Showreel coming soon.</p>
                ) : reel.source_type === "youtube" ? (
                    <Embed id={reel.youtube_id!} title={reel.title} />
                ) : (
                    <video key={reel.id} style={frame} controls playsInline preload="none" poster={thumbnail(cloudName, reel)}>
                        <source src={media(cloudName, reel).hls} type="application/vnd.apple.mpegurl" />
                        <source src={media(cloudName, reel).mp4} type="video/mp4" />
                    </video>
                )}

                <h2 style={heading}>Selected work</h2>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 24 }}>
                    {[{ id: "all", name: "All" }, ...categories].map((c) => (
                        <button key={c.id} style={button(active === c.id)} aria-pressed={active === c.id} onClick={() => setActive(c.id)}>
                            {c.name}
                        </button>
                    ))}
                </div>
                {playing && (
                    <div ref={player} style={{ marginBottom: 28 }}>
                        {playing.source_type === "youtube" ? (
                            <Embed id={playing.youtube_id!} title={playing.title} />
                        ) : (
                            <video key={playing.id} style={{ ...frame, maxHeight: "80vh" }} controls autoPlay playsInline poster={thumbnail(cloudName, playing)}>
                                {/* Safari streams HLS; other browsers use the optimised MP4. */}
                                <source src={media(cloudName, playing).hls} type="application/vnd.apple.mpegurl" />
                                <source src={media(cloudName, playing).mp4} type="video/mp4" />
                            </video>
                        )}
                        <p style={{ color: MUTED }}>{playing.title}. {playing.description}</p>
                        <button style={button()} onClick={() => setPlaying(null)}>Close video</button>
                    </div>
                )}
                {(note || !shown.length) && <p style={{ color: MUTED }}>{note || "Projects are being added."}</p>}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 300px), 1fr))", gap: 22 }}>
                    {shown.map((v) => (
                        <button key={v.id} onClick={() => setPlaying(v)} style={{ padding: 0, border: 0, background: "none", color: "inherit", textAlign: "left", cursor: "pointer" }}>
                            <img src={thumbnail(cloudName, v)} alt="" loading="lazy" style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", border: `1px solid ${LINE}`, borderRadius: 6 }} />
                            <span style={{ display: "block", font: `500 21px ${SERIF}`, marginTop: 8 }}>{v.title}</span>
                        </button>
                    ))}
                </div>

                <h2 style={heading}>About me</h2>
                <p style={{ color: MUTED, maxWidth: 620 }}>
                    I’m Bunny, an intermediate video editor working in DaVinci Resolve on short-form and long-form projects: editing, color grading, transitions and visual effects.
                </p>

                <h2 style={heading}>Contact</h2>
                <form onSubmit={send} style={{ display: "grid", gap: 14, maxWidth: 560 }}>
                    <input style={input} name="name" placeholder="Client name" aria-label="Client name" required maxLength={100} />
                    <input style={input} name="email" type="email" placeholder="Email address" aria-label="Email address" required />
                    <input style={input} name="phone" type="tel" placeholder="Phone number" aria-label="Phone number" required maxLength={30} />
                    <select style={input} name="service" aria-label="Service required" required defaultValue="">
                        <option value="" disabled>Service required</option>
                        {SERVICES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                    <textarea style={input} name="details" rows={5} placeholder="Project details" aria-label="Project details" required minLength={10} maxLength={4000} />
                    <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999 }} />
                    <button style={button(true)} disabled={sending || !siteUrl}>{sending ? "Sending…" : "Send enquiry"}</button>
                    <p role="status">{message}</p>
                </form>
                <p>
                    <a style={{ color: GOLD }} href={`mailto:${EMAIL}`}>{EMAIL}</a>
                    {" · "}
                    <a style={{ color: GOLD }} href={INSTAGRAM} target="_blank" rel="noopener noreferrer">Instagram</a>
                    {" · "}
                    <a style={{ color: GOLD }} href={YOUTUBE} target="_blank" rel="noopener noreferrer">YouTube</a>
                </p>
            </div>
        </div>
    )
}

addPropertyControls(BunnyPortfolio, {
    siteUrl: { type: ControlType.String, title: "Netlify URL", placeholder: "https://your-site.netlify.app" },
    supabaseUrl: { type: ControlType.String, title: "Supabase URL" },
    supabaseKey: { type: ControlType.String, title: "Public key", description: "Anon / publishable key only. Never the secret key." },
    cloudName: { type: ControlType.String, title: "Cloud name" },
})
