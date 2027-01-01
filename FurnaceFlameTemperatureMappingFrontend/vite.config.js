import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: '/v2/',
  plugins: [react()],
  server: {
       //https: {
       //  key: fs.readFileSync('./key.pem'),
      //cert: fs.readFileSync('./cert.pem'),
     //},
    host: '0.0.0.0',
    port: 5176,
    proxy: {
      '/api': {
        target: 'http://localhost:5215',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      },
      '/ml-api': {
        target: 'http://127.0.0.1:8173',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ml-api/, '')
      }
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 5176,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5215',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, '')
      },
      '/ml-api': {
        target: 'http://127.0.0.1:8173',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ml-api/, '')
      }
    }
  }
})
