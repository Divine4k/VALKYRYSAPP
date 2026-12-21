# Signs the phone app's APK (APK Signature Scheme v2, RSA + SHA-256), without the Android SDK:
#   python3 tools/sign_apk.py unsigned.apk signed.apk keys/android-signing.pem
#   python3 tools/sign_apk.py --new-key keys/android-signing.pem      makes the key file (private key + certificate), once
# The key file holds a PEM private key and its PEM certificate. Every update of the app must be signed with the SAME key,
# or phones refuse to install it over the old one. It is not in git; a copy is kept in the Claude Project (android-signing.txt).
# The APK must be aligned already (the Gradle build does that) and have no v1 signature (minSdk 29 needs none).
import hashlib, struct, sys, datetime

MAGIC = b"APK Sig Block 42"
V2_ID = 0x7109871A
RSA_PKCS1_SHA256 = 0x0103
CHUNK = 1 << 20


def lp(b): return struct.pack("<I", len(b)) + b


def find_eocd(data):
    i = data.rfind(b"PK\x05\x06")
    if i < 0 or struct.unpack("<H", data[i + 20:i + 22])[0] != len(data) - i - 22: raise SystemExit("not a plain zip (end record not found)")
    return i


def content_digest(parts):
    digests = []
    for part in parts:
        for o in range(0, len(part), CHUNK):
            c = part[o:o + CHUNK]
            digests.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(c)) + c).digest())
    return hashlib.sha256(b"\x5a" + struct.pack("<I", len(digests)) + b"".join(digests)).digest()


def new_key(path):
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Valkyrys app")])
    now = datetime.datetime(2026, 1, 1)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now).not_valid_after(now + datetime.timedelta(days=365 * 40)).sign(key, hashes.SHA256()))
    open(path, "wb").write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
                           + cert.public_bytes(serialization.Encoding.PEM))
    print("key written:", path)


def sign(src, dst, keyfile):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    pem = open(keyfile, "rb").read()
    key = serialization.load_pem_private_key(pem, None)
    cert = x509.load_pem_x509_certificate(pem[pem.index(b"-----BEGIN CERTIFICATE-----"):])
    data = open(src, "rb").read()
    e = find_eocd(data)
    cd_size, cd_off = struct.unpack("<II", data[e + 12:e + 20])
    if cd_off + cd_size != e: raise SystemExit("unexpected bytes between the central directory and the end record")
    if data[cd_off - 16:cd_off] == MAGIC: raise SystemExit("this APK is signed already")
    if b"META-INF/MANIFEST.MF" in data[cd_off:e]: raise SystemExit("this APK has a v1 (jar) signature; sign the unsigned build")
    entries, cd, eocd = data[:cd_off], data[cd_off:e], data[e:]
    # for the digest the end record points at where the signing block starts, which is the old place of the central directory
    digest = content_digest([entries, cd, eocd])
    signed = lp(lp(struct.pack("<I", RSA_PKCS1_SHA256) + lp(digest))) + lp(lp(cert.public_bytes(serialization.Encoding.DER))) + lp(b"")
    sig = key.sign(signed, padding.PKCS1v15(), hashes.SHA256())
    pub = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    signer = lp(signed) + lp(lp(struct.pack("<I", RSA_PKCS1_SHA256) + lp(sig))) + lp(pub)
    value = lp(lp(signer))
    pair = struct.pack("<QI", 4 + len(value), V2_ID) + value
    size = len(pair) + 8 + 16
    block = struct.pack("<Q", size) + pair + struct.pack("<Q", size) + MAGIC
    eocd2 = eocd[:16] + struct.pack("<I", cd_off + len(block)) + eocd[20:]
    open(dst, "wb").write(entries + block + cd + eocd2)
    print("signed:", dst, len(entries) + len(block) + len(cd) + len(eocd2), "bytes; certificate SHA-256", hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest())


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "--new-key": new_key(a[1])
    elif len(a) == 3: sign(*a)
    else: raise SystemExit(__doc__ or "usage: sign_apk.py unsigned.apk signed.apk key.pem")
