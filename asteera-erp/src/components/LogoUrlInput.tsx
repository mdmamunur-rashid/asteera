"use client";
import { useState } from "react";

function compressLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : "";
      if (!src) return reject(new Error("Empty image"));
      // Keep SVG or already-small images as-is
      if (file.type === "image/svg+xml" || src.length < 180_000) {
        return resolve(src);
      }
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const maxW = 520;
        const maxH = 220;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(src);
        ctx.drawImage(img, 0, 0, w, h);
        // Preserve transparency with WebP/PNG
        const webp = canvas.toDataURL("image/webp", 0.88);
        resolve(webp.length < src.length ? webp : canvas.toDataURL("image/png"));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export default function LogoUrlInput({
  name = "logoUrl",
  initialUrl = "",
  placeholder = "Paste logo URL or upload image",
}: {
  name?: string;
  initialUrl?: string;
  placeholder?: string;
}) {
  const [val, setVal] = useState(initialUrl);
  const [err, setErr] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr("");
    try {
      const dataUrl = await compressLogoFile(file);
      if (dataUrl.length > 750_000) {
        setErr("Image is too large even after compression. Please use a smaller PNG/WebP or paste a URL.");
        return;
      }
      setVal(dataUrl);
    } catch {
      setErr("Failed to read logo image.");
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <input type="hidden" name={name} value={val} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="text"
          value={val.startsWith("data:") ? "(Uploaded image ready — click Save)" : val}
          onChange={(e) => { setErr(""); setVal(e.target.value); }}
          placeholder={placeholder}
          style={{ flex: 1, minWidth: 170 }}
        />
        <label className="btn secondary" style={{ padding: "5px 9px", fontSize: 11.5, cursor: "pointer", margin: 0 }}>
          Upload Logo
          <input type="file" accept="image/*" onChange={onFile} style={{ display: "none" }} />
        </label>
        {val && (
          <button type="button" className="link" style={{ fontSize: 11.5 }} onClick={() => { setErr(""); setVal(""); }}>
            Clear
          </button>
        )}
      </div>
      {err && <small style={{ color: "#b91c1c", fontWeight: 600 }}>{err}</small>}
      {val && (
        <div>
          <img
            src={val}
            alt="Logo preview"
            style={{ maxHeight: 48, maxWidth: 160, objectFit: "contain", border: "1px solid var(--line)", borderRadius: 6, padding: 3, background: "#fff" }}
          />
        </div>
      )}
    </div>
  );
}
