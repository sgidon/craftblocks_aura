import './styles/main.css';
import { OnboardingUI } from './ui/onboarding';
import { XRApp } from './xr/xrApp';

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
});

// Check WebXR immersive-ar availability on load
void app.isImmersiveArSupported().then((supported) => {
  onboarding.setArSupported(supported);
});
