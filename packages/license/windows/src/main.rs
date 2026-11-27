use std::{io::{self, Write, Read}, fs, env};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Sha256, Digest};
use ed25519_dalek::{Signer, SigningKey};
use chrono::{Local, NaiveDate};

fn ask(label: &str) -> Result<String, String> {
    print!("{label}: "); io::stdout().flush().map_err(|e| e.to_string())?;
    let mut s = String::new(); io::stdin().read_line(&mut s).map_err(|e| e.to_string())?;
    Ok(s.trim().to_owned())
}
fn run() -> Result<(), String> {
    println!("Restaurant POS License Generator\n");
    let secret = env::var("LICENSE_SECRET").ok().filter(|s| !s.is_empty()).or_else(|| {
        let path = env::current_exe().ok()?.parent()?.join("license-secret.txt");
        fs::read_to_string(path).ok().map(|s| s.trim().to_owned())
    }).ok_or("Set LICENSE_SECRET or place license-secret.txt beside this EXE. Use the same master secret as your POS build.")?;
    if secret.len() < 16 { return Err("Master secret must contain at least 16 characters".into()); }
    let restaurant = ask("Restaurant name")?;
    let email = ask("Owner email")?;
    if restaurant.is_empty() || !email.contains('@') { return Err("Restaurant name and valid email are required".into()); }
    let expiry = ask("Expiry date (YYYY-MM-DD)")?;
    let date = NaiveDate::parse_from_str(&expiry, "%Y-%m-%d").map_err(|_| "Invalid expiry date")?;
    if date < Local::now().date_naive() { return Err("Expiry cannot be in the past".into()); }
    let devices = ask("Number of devices [1]")?;
    let devices: u32 = if devices.is_empty() {1} else {devices.parse().map_err(|_| "Invalid device count")?};
    if devices == 0 { return Err("At least one device is required".into()); }
    let mut random = [0u8; 4];
    // Windows system RNG, independent of external runtime installations.
    #[link(name = "bcrypt")]
    extern "system" { fn BCryptGenRandom(h: isize, buffer: *mut u8, length: u32, flags: u32) -> i32; }
    if unsafe { BCryptGenRandom(0, random.as_mut_ptr(), 4, 2) } != 0 { return Err("Windows random generator failed".into()); }
    let payload = serde_json::json!({"restaurantName":restaurant,"email":email,"issuedAt":Local::now().format("%Y-%m-%d").to_string(),"expiresAt":expiry,"maxDevices":devices,"features":["dine-in","takeaway","delivery","kds","reports","multi-terminal"],"licenseId":hex::encode_upper(random)});
    let encoded = URL_SAFE_NO_PAD.encode(payload.to_string());
    let seed: [u8; 32] = Sha256::digest(secret.as_bytes()).into();
    let signer = SigningKey::from_bytes(&seed);
    let key = format!("RPOS2.{}.{}", encoded, hex::encode(signer.sign(encoded.as_bytes()).to_bytes()));
    println!("\nLicense key:\n\n{key}\n");
    let output = env::current_exe().map_err(|e| e.to_string())?.parent().ok_or("Missing output directory")?.join(format!("license-{}.txt",payload["licenseId"].as_str().unwrap()));
    fs::write(&output, format!("Restaurant: {restaurant}\nEmail: {email}\nExpires: {expiry}\nDevices: {devices}\n\n{key}\n")).map_err(|e| e.to_string())?;
    println!("Saved to {}", output.display());
    Ok(())
}
fn main() {
    let result = run();
    if let Err(ref e) = result { eprintln!("Error: {e}"); }
    println!("\nPress Enter to close.");
    let _ = io::stdin().read(&mut [0u8]);
    if result.is_err() { std::process::exit(1); }
}

#[cfg(test)]
#[path = "../../../../apps/desktop/src-tauri/src/license.rs"]
mod desktop_license;

#[cfg(test)]
mod tests {
    use super::*;
    fn key(expiry: &str) -> String {
        let seed: [u8; 32] = Sha256::digest(b"license-compatibility-test-only").into();
        let signer = SigningKey::from_bytes(&seed);
        let payload = serde_json::json!({"restaurantName":"QA","email":"qa@example.com","issuedAt":"2020-01-01","expiresAt":expiry,"maxDevices":3,"features":["kds"],"licenseId":"TEST"});
        let encoded = URL_SAFE_NO_PAD.encode(payload.to_string());
        format!("RPOS2.{}.{}", encoded, hex::encode(signer.sign(encoded.as_bytes()).to_bytes()))
    }
    #[test]
    fn desktop_accepts_public_key_signature() { assert!(desktop_license::verify_license(&key("2099-12-31")).valid); }
    #[test]
    fn desktop_rejects_expired_and_modified_licenses() {
        assert!(!desktop_license::verify_license(&key("2020-01-02")).valid);
        assert!(!desktop_license::verify_license(&(key("2099-12-31") + "0")).valid);
        assert!(!desktop_license::verify_license("RPOS.legacy.invalid").valid);
    }
}
