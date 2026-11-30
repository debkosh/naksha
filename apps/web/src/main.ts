import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import './style.css';
import { watchForUpdates } from './lib/update';

createApp(App).use(createPinia()).mount('#app');

if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', watchForUpdates);
