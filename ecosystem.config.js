/**
 * PM2 Ecosystem Configuration for Production
 * 
 * Usage:
 *   pm2 start ecosystem.config.js
 *   pm2 logs webrtc-backend
 *   pm2 restart webrtc-backend
 *   pm2 stop webrtc-backend
 *   pm2 delete webrtc-backend
 * 
 * Auto-restart on system reboot:
 *   pm2 startup
 *   pm2 save
 */

module.exports = {
  apps: [
    {
      name: 'webrtc-backend',
      script: './index.js',
      
      // Instance options
      instances: 1, // Single instance (increase for load balancing)
      exec_mode: 'fork', // Use 'cluster' for multiple instances
      
      // Environment
      env_production: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
      
      // Logging
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      error_file: './logs/error.log',
      out_file: './logs/output.log',
      log_file: './logs/combined.log',
      merge_logs: true,
      
      // Auto-restart configuration
      watch: false, // Set to true only in development
      max_memory_restart: '500M', // Restart if memory exceeds 500MB
      min_uptime: '10s', // Min uptime before considering app stable
      max_restarts: 10, // Max restarts within min_uptime before giving up
      
      // Graceful shutdown
      kill_timeout: 5000, // Time to wait for graceful shutdown
      listen_timeout: 3000, // Time to wait for app to listen
      
      // Advanced features
      autorestart: true, // Auto-restart on crash
      cron_restart: '0 3 * * *', // Optional: Restart daily at 3 AM
      
      // Source map support for better error traces
      node_args: '--enable-source-maps',
      
      // Exponential backoff restart delay
      exp_backoff_restart_delay: 100,
    },
  ],
};
