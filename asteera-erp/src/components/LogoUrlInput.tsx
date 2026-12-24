"use client";
import { useState } from "react";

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

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      alert("Please choose a logo image under 1.5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setVal(reader.result);
    };
    reader.readAsDataURL(file);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <input type="hidden" name={name} value={val} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="text"
          value={val.startsWith("data:") ? "(Uploaded image)" : val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={placeholder}
          style={{ flex: 1, minWidth: 170 }}
        />
        <label className="btn secondary" style={{ padding: "5px 9px", fontSize: 11.5, cursor: "pointer", margin: 0 }}>
          Upload Logo
          <input type="file" accept="image/*" onChange={onFile} style={{ display: "none" }} />
        </label>
        {val && (
          <button type="button" className="link" style={{ fontSize: 11.5 }} onClick={() => setVal("")}>
            Clear
          </button>
        )}
      </div>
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
