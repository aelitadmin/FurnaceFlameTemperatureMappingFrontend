# Secrets Management Guide

## Current State

The frontend currently has encryption keys stored in `.env` files with `VITE_` prefix. These keys are **exposed in the browser** because Vite bundles them into the JavaScript code.

## Problem

```javascript
// Anyone can see this in browser DevTools (Sources tab)
var VITE_TRANSIT_KEY = "mONX2GQnJAmRwkNWyircGQCLrSsSkmtvwa0DN6-ppFY=";
```

This means the encryption provides **zero security** since the decryption key is public.

## Recommended Solution: Server-Side Secret Management

### Option 1: Server-Side Configuration File (Recommended)

Store secrets in a server-side config file that the backend reads. The frontend never sees the actual keys.

**Backend (Python/Node.js):**
```python
# config.py (on server, not in git)
import os
from dotenv import load_dotenv

load_dotenv('/path/to/secrets/.env')  # Server-side file

TRANSIT_KEY = os.getenv('TRANSIT_KEY')
TRANSIT_OUT_KEY = os.getenv('TRANSIT_OUT_KEY')
ML_API_KEY = os.getenv('ML_API_KEY')
```

**Frontend:**
```javascript
// Remove VITE_ prefixed keys from frontend .env
// Frontend makes normal API calls, backend handles encryption
```

**Setup on Server:**
```bash
# On your server (not in git)
mkdir -p /etc/furnace-app/secrets
chmod 700 /etc/furnace-app/secrets

# Create secrets file
cat > /etc/furnace-app/secrets/.env << EOF
TRANSIT_KEY=your-actual-transit-key-here
TRANSIT_OUT_KEY=your-actual-transit-out-key-here
ML_API_KEY=your-ml-api-key-here
EOF

chmod 600 /etc/furnace-app/secrets/.env
```

### Option 2: Backend Proxy for External APIs

Frontend never directly calls external APIs with keys. Backend handles all external API calls.

**Frontend:**
```javascript
// Frontend calls backend without secrets
const response = await api.post('/predict', { temperature: 1200 });
```

**Backend:**
```python
# Backend has the secrets and makes the actual ML API call
@app.post('/predict')
async def predict(data: dict):
    ml_api_key = os.getenv('ML_API_KEY')  # Server-side secret
    response = requests.post(
        'http://localhost:8173/predict',
        json=data,
        headers={'Authorization': f'Bearer {ml_api_key}'}
    )
    return response.json()
```

### Option 3: Environment Variables on Server

Set environment variables server-side instead of in frontend code.

**Systemd Service:**
```ini
# /etc/systemd/system/furnace-backend.service
[Service]
Environment="TRANSIT_KEY=your-actual-key"
Environment="TRANSIT_OUT_KEY=your-actual-out-key"
Environment="ML_API_URL=http://localhost:8173"
```

**Docker:**
```yaml
# docker-compose.yml
services:
  backend:
    environment:
      - TRANSIT_KEY=${TRANSIT_KEY}
      - TRANSIT_OUT_KEY=${TRANSIT_OUT_KEY}
    env_file:
      - /etc/furnace-app/secrets/.env
```

## Immediate Actions (What to Do Now)

### 1. Remove VITE_ Keys from Frontend .env

```bash
# Remove these from frontend .env files:
# VITE_TRANSIT_KEY
# VITE_TRANSIT_OUT_KEY
```

### 2. Update Frontend to Not Use Encryption

Since the keys are exposed, client-side encryption provides no security. Remove encryption from frontend:

**api.js:**
```javascript
// Remove encryption from request interceptor
api.interceptors.request.use(async (config) => {
  const token = localStorage.getItem("authToken");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // Remove encryption code here
  return config;
});

// Remove decryption from response interceptor
api.interceptors.response.use(
  (response) => response,  // Remove decryption
  async (error) => {
    if (error.response?.status === 401) {
      localStorage.clear();
      window.location.href = "/";
    }
    return Promise.reject(error);
  }
);
```

### 3. Move Encryption to Backend Only

Let the backend handle encryption/decryption. Frontend sends plain HTTP, backend encrypts before storage.

**Backend (Python example):**
```python
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

class CryptoService:
    def __init__(self):
        self.key = os.getenv('TRANSIT_KEY')  # Server-side secret

    def encrypt(self, data):
        aesgcm = AESGCM(self.key)
        return aesgcm.encrypt(nonce, data, aad)

    def decrypt(self, encrypted_data):
        aesgcm = AESGCM(self.key)
        return aesgcm.decrypt(nonce, encrypted_data, aad)
```

### 4. Use HTTPS/TLS for Transport Security

When you have HTTPS, the traffic between browser and server is encrypted. This is sufficient for most use cases.

**Rely on:**
- HTTPS/TLS for transport encryption (browser ↔ server)
- Server-side encryption for data at rest (server storage)
- Proper authentication (JWT, session management)

**Don't rely on:**
- Client-side encryption with exposed keys (provides no security)

## Migration Steps

### Phase 1: Remove Exposed Keys (Do Now)
1. Remove `VITE_TRANSIT_KEY` and `VITE_TRANSIT_OUT_KEY` from frontend `.env`
2. Remove encryption code from `api.js` and `furnaceCrypto.js`
3. Deploy frontend without encryption
4. Backend handles all encryption

### Phase 2: Server-Side Secrets (When Ready)
1. Create server-side config file at `/etc/furnace-app/secrets/.env`
2. Update backend to read from server-side config
3. Set proper file permissions (chmod 600)
4. Test that secrets are not exposed in frontend

### Phase 3: HTTPS (When You Have SSL)
1. Enable HTTPS on your server
2. Add HSTS header
3. Redirect HTTP to HTTPS
4. Update all API URLs to use HTTPS

## Security Best Practices

### File Permissions
```bash
# Secrets directory: only owner can access
chmod 700 /etc/furnace-app/secrets

# Secrets file: only owner can read/write
chmod 600 /etc/furnace-app/secrets/.env

# Verify
ls -la /etc/furnace-app/secrets/
# Should show: -rw------- (600)
```

### Never Commit Secrets
```bash
# .gitignore (already added)
.env
.env.local
*.pem
*.key
```

### Rotate Keys Regularly
- Change encryption keys every 90 days
- Re-encrypt data with new keys
- Document key rotation process

### Audit Secret Access
- Log who accesses secret files
- Monitor for unauthorized access
- Use audit trails for compliance

## Example: Complete Server Setup

```bash
# 1. Create secrets directory
sudo mkdir -p /etc/furnace-app/secrets
sudo chmod 700 /etc/furnace-app/secrets

# 2. Create secrets file
sudo nano /etc/furnace-app/secrets/.env
# Add your secrets here

# 3. Set permissions
sudo chmod 600 /etc/furnace-app/secrets/.env

# 4. Create systemd service
sudo nano /etc/systemd/system/furnace-backend.service
# Add service config with EnvironmentFile=/etc/furnace-app/secrets/.env

# 5. Start service
sudo systemctl enable furnace-backend
sudo systemctl start furnace-backend
```

## Verification

Check that secrets are not exposed in frontend:

```bash
# Build frontend
npm run build

# Check bundled JavaScript
grep -r "TRANSIT_KEY" dist/
# Should return nothing if properly removed

# Check browser DevTools
# Open Sources tab, search for "TRANSIT_KEY"
# Should find nothing
```

## Summary

| Approach | Security | Complexity | Recommendation |
|----------|----------|------------|----------------|
| Client-side encryption with exposed keys | ❌ None | Low | **Don't use** |
| Server-side config file | ✅ High | Medium | **Recommended** |
| Backend proxy for APIs | ✅ High | Medium | **Recommended** |
| Environment variables on server | ✅ High | Low | **Good** |
| External secret manager | ✅ Very High | High | Not needed currently |

**Current Recommendation:** Use Option 1 (Server-side config file) or Option 2 (Backend proxy) since you can't use external secret managers.
