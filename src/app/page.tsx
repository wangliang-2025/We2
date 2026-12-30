import { OnboardingWizard } from "@/components/home/onboarding-wizard";
import { HomeBoard } from "@/components/home/home-board";

export default function Home() {
  return (
    <div className="space-y-5 animate-fade-up">
      <OnboardingWizard />
      <HomeBoard />
    </div>
  );
}
