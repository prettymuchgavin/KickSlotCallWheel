class KickClient {
    constructor() {
        // Kick rotated their Pusher app key from 32cbd69e4b950bf97679 to 34bf7a0ff419a2a775b9
        this.pusherKeys = [
            '34bf7a0ff419a2a775b9', // Active Kick Pusher Key (2024-2026)
            '32cbd69e4b950bf97679'  // Fallback key
        ];
        this.currentKeyIndex = 0;
        this.pusherCluster = 'us2';
        this.pusher = null;
        this.channel = null;
        this.altChannel = null;
        this.chatroomId = null;
        this.channelUsername = '';
        this.onMessageCallback = null;
        this.onStatusChange = null;
        this.isExplicitDisconnect = false;
    }

    async connect(username, onMessage, onStatusChange) {
        this.isExplicitDisconnect = false;
        this.channelUsername = username;
        this.onMessageCallback = onMessage;
        if (onStatusChange) this.onStatusChange = onStatusChange;

        if (this.onStatusChange) {
            this.onStatusChange('connecting', `Resolving @${username}...`);
        }

        // 1. Get Chatroom ID
        try {
            this.chatroomId = await this.getChatroomId(username);
        } catch (e) {
            console.error('[KickClient] Failed to fetch Chatroom ID for username:', username, e);
            if (this.onStatusChange) {
                this.onStatusChange('error', 'Auto-lookup failed. Enter Chatroom ID manually.');
            }
            throw e;
        }

        this.connectById(this.chatroomId, onMessage, onStatusChange);
    }

    connectById(id, onMessage, onStatusChange) {
        this.isExplicitDisconnect = false;
        this.chatroomId = id;
        this.onMessageCallback = onMessage;
        if (onStatusChange) this.onStatusChange = onStatusChange;

        this.disconnectPusherOnly();

        const key = this.pusherKeys[this.currentKeyIndex] || this.pusherKeys[0];
        console.log(`[KickClient] Connecting to Pusher (Key: ${key.slice(0, 6)}..., Cluster: ${this.pusherCluster})...`);

        if (this.onStatusChange) {
            this.onStatusChange('connecting', `Connecting to chatroom ${id}...`);
        }

        try {
            this.pusher = new Pusher(key, {
                cluster: this.pusherCluster,
                forceTLS: true,
                enabledTransports: ['ws', 'wss']
            });
        } catch (err) {
            console.error('[KickClient] Pusher constructor error:', err);
            if (this.onStatusChange) {
                this.onStatusChange('error', 'Pusher init error');
            }
            return;
        }

        // Monitor connection state
        this.pusher.connection.bind('state_change', (states) => {
            console.log(`[KickClient] Pusher state changed: ${states.previous} -> ${states.current}`);
            if (this.isExplicitDisconnect) return;

            if (states.current === 'connected') {
                if (this.onStatusChange) {
                    this.onStatusChange('connecting', 'Subscribing to chat...');
                }
            } else if (states.current === 'connecting') {
                if (this.onStatusChange) {
                    this.onStatusChange('connecting', 'Connecting...');
                }
            } else if (states.current === 'unavailable' || states.current === 'failed') {
                console.warn(`[KickClient] Pusher connection ${states.current}.`);
                this.handleKeyOrConnectionFailure();
            } else if (states.current === 'disconnected') {
                if (!this.isExplicitDisconnect && this.onStatusChange) {
                    this.onStatusChange('disconnected', 'Disconnected');
                }
            }
        });

        this.pusher.connection.bind('error', (err) => {
            console.error('[KickClient] Pusher connection error:', err);
            if (this.isExplicitDisconnect) return;

            const errData = err && err.data;
            if (errData && (errData.code === 4001 || (typeof errData.message === 'string' && errData.message.includes('not in this cluster')))) {
                this.handleKeyOrConnectionFailure();
            }
        });

        // Subscriptions
        const v2ChannelName = `chatrooms.${id}.v2`;
        console.log(`[KickClient] Subscribing to ${v2ChannelName}...`);
        this.channel = this.pusher.subscribe(v2ChannelName);

        const handleChatData = (data) => {
            let parsed = data;
            if (typeof data === 'string') {
                try {
                    parsed = JSON.parse(data);
                } catch (e) {
                    console.error('[KickClient] Failed to parse chat JSON:', e);
                    return;
                }
            }
            if (this.onMessageCallback) {
                this.onMessageCallback(parsed);
            }
        };

        // Listen for all standard Kick event names
        this.channel.bind('App\\Events\\ChatMessageEvent', handleChatData);
        this.channel.bind('App\\Events\\ChatMessageSentEvent', handleChatData);
        this.channel.bind('ChatMessageEvent', handleChatData);

        this.channel.bind('pusher:subscription_succeeded', () => {
            console.log(`[KickClient] ✅ Subscription Succeeded! Live on ${v2ChannelName}`);
            if (this.onStatusChange) {
                const label = this.channelUsername ? `Live: @${this.channelUsername}` : `Live: Chatroom ${id}`;
                this.onStatusChange('connected', label);
            }
        });

        this.channel.bind('pusher:subscription_error', (status) => {
            console.warn(`[KickClient] Subscription error on ${v2ChannelName} (status ${status}). Trying fallback without .v2...`);
            const fallbackName = `chatrooms.${id}`;
            this.altChannel = this.pusher.subscribe(fallbackName);
            this.altChannel.bind('App\\Events\\ChatMessageEvent', handleChatData);
            this.altChannel.bind('App\\Events\\ChatMessageSentEvent', handleChatData);
            this.altChannel.bind('ChatMessageEvent', handleChatData);

            this.altChannel.bind('pusher:subscription_succeeded', () => {
                console.log(`[KickClient] ✅ Fallback Subscription Succeeded to ${fallbackName}!`);
                if (this.onStatusChange) {
                    const label = this.channelUsername ? `Live: @${this.channelUsername}` : `Live: Chatroom ${id}`;
                    this.onStatusChange('connected', label);
                }
            });

            this.altChannel.bind('pusher:subscription_error', (altStatus) => {
                console.error(`[KickClient] ❌ Subscription error on fallback ${fallbackName} (status ${altStatus})`);
                if (this.onStatusChange) {
                    this.onStatusChange('error', 'Subscription failed');
                }
            });
        });
    }

    handleKeyOrConnectionFailure() {
        if (this.isExplicitDisconnect) return;
        if (this.currentKeyIndex + 1 < this.pusherKeys.length) {
            this.currentKeyIndex++;
            console.warn(`[KickClient] Attempting failover to backup Pusher key (index ${this.currentKeyIndex})...`);
            if (this.chatroomId) {
                this.connectById(this.chatroomId, this.onMessageCallback, this.onStatusChange);
            }
        } else {
            console.error('[KickClient] All Pusher connection attempts and keys failed.');
            if (this.onStatusChange) {
                this.onStatusChange('error', 'Connection failed');
            }
        }
    }

    disconnectPusherOnly() {
        if (this.pusher) {
            try {
                if (this.channel) {
                    this.channel.unbind_all();
                    this.pusher.unsubscribe(this.channel.name);
                    this.channel = null;
                }
                if (this.altChannel) {
                    this.altChannel.unbind_all();
                    this.pusher.unsubscribe(this.altChannel.name);
                    this.altChannel = null;
                }
                this.pusher.disconnect();
            } catch (e) {
                console.warn('[KickClient] Error during disconnect:', e);
            }
            this.pusher = null;
        }
    }

    disconnect() {
        this.isExplicitDisconnect = true;
        this.disconnectPusherOnly();
        this.chatroomId = null;
        this.channelUsername = '';
        this.currentKeyIndex = 0; // Reset to primary key
        if (this.onStatusChange) {
            this.onStatusChange('disconnected', 'Disconnected');
        }
        console.log('[KickClient] Disconnected from Kick chat');
    }

    async getChatroomId(username) {
        // Direct fetch to Kick channel API
        const cleanUser = encodeURIComponent(username.trim().toLowerCase());
        const url = `https://kick.com/api/v2/channels/${cleanUser}`;

        try {
            const response = await fetch(url, { headers: { 'Accept': 'application/json' } });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (data && data.chatroom && data.chatroom.id) {
                return data.chatroom.id;
            }
            if (data && data.id) {
                return data.id;
            }
            throw new Error('No chatroom ID found in response');
        } catch (error) {
            console.warn('[KickClient] Direct channel fetch failed. Trying CORS proxy...', error.message);
            // Fallback attempt via public CORS proxy
            try {
                const proxyUrl = `https://corsproxy.io/?url=${encodeURIComponent(url)}`;
                const proxyRes = await fetch(proxyUrl);
                if (proxyRes.ok) {
                    const data = await proxyRes.json();
                    if (data && data.chatroom && data.chatroom.id) {
                        return data.chatroom.id;
                    }
                }
            } catch (proxyErr) {
                console.warn('[KickClient] Proxy fetch also failed:', proxyErr.message);
            }
            throw error;
        }
    }

    async getUserFollowInfo(channelUsername, username) {
        if (!channelUsername || !username) return null;
        try {
            const cleanChan = encodeURIComponent(channelUsername.trim().toLowerCase());
            const cleanUser = encodeURIComponent(username.trim().toLowerCase());
            const url = `https://kick.com/api/v2/channels/${cleanChan}/users/${cleanUser}`;
            const response = await fetch(url);
            if (response.ok) {
                return await response.json();
            }
        } catch (e) {
            console.warn('[KickClient] Follow info fetch error:', e.message);
        }
        return null;
    }
}
