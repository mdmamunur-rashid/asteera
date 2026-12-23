import PwaInstallClient from "@/components/PwaInstallClient";
import { getDefaultBrand } from "@/lib/settings";
import { login } from "./actions";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ error }, brand] = await Promise.all([searchParams, getDefaultBrand()]);
  return (
    <div className="login-page">
      <form action={login} className="login">
        {brand.logoUrl && (
          <div style={{ width: "100%", height: 84, display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
            <img src={brand.logoUrl} alt={brand.name} style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto", objectFit: "contain" }} />
          </div>
        )}
        <h2>{brand.name} ERP</h2>
        <p className="login-sub">Sign in to manage orders, stock, production &amp; accounts</p>
        {error && <div className="err">{error}</div>}
        <label>
          Email or phone
          <input name="identifier" autoComplete="username" placeholder="Enter your email or phone" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required />
        </label>
        <button className="btn" style={{ width: "100%", minHeight: 42, fontSize: 14, marginTop: 4 }}>Sign in</button>
        <PwaInstallClient />
      </form>
    </div>
  );
}
