import './styles/main.css';
import { initPwa } from './pwa/registerSw';
import { OnboardingUI } from './ui/onboarding';
import { XRApp } from './xr/xrApp';

const pwa = initPwa();

const canvasContainer = document.getElementById('xr-canvas-container')!;
const onboardingEl = document.getElementById('onboarding')!;

let onboarding: OnboardingUI;

const app = new XRApp(canvasContainer, {
  onSessionStart: () => {
    onboarding.hide();
  },
  onSessionEnd: () => {
    onboarding.show();
  },
});

onboarding = new OnboardingUI(onboardingEl, {
  onStartAr: async () => {
    await app.startArSession();
  },
  onInstallApp: async () => {
    await pwa.promptInstall();
  },
});

pwa.onAvailabilityChange((available) => {
  onboarding.setInstallAvailable(available);
});

// Check WebXR immersive-ar availability on load
void app.isImmersiveArSupported().then((supported) => {
  onboarding.setArSupported(supported);
});
