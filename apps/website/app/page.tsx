import { JsonLd } from "../lib/seo/JsonLd";
import { buildPageSchema, HOME_PAGE_DESCRIPTOR } from "../lib/seo/page";
import { AgentBehaviours } from "./components/home/AgentBehaviours";
import { AgentReadable } from "./components/home/AgentReadable";
import { ClosingCta } from "./components/home/ClosingCta";
import { Features } from "./components/home/Features";
import { Hero } from "./components/home/Hero";
import { HomeFaq } from "./components/home/HomeFaq";
import { InYourCodebase } from "./components/home/InYourCodebase";
import { LayoutByMath } from "./components/home/LayoutByMath";
import { Measured } from "./components/home/Measured";

export default function HomePage() {
  return (
    <>
      <JsonLd data={buildPageSchema(HOME_PAGE_DESCRIPTOR)} />
      <main className="home">
        <Hero />
        <AgentBehaviours />
        <LayoutByMath />
        <AgentReadable />
        <InYourCodebase />
        <Measured />
        <Features />
        <HomeFaq />
        <ClosingCta />
      </main>
    </>
  );
}
