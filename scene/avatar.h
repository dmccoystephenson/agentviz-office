// avatar.h: you, walking the floor. The page sends it as one zone of its own
// kind while walk mode is on (web/office-frame.js): x0/z0 where you stand,
// extras facing, walk phase, moving.
#pragma once

#include "person.h"

namespace office {

constexpr int ZONE_AVATAR = 2;

inline void drawAvatar(Host& h, const agentviz::Zone& z, float t) {
    Desk g{};
    g.px = z.x0; g.pz = z.z0; g.facing = z.extra[0]; g.walk = z.extra[1];
    g.pose = z.extra[2] > 0.5f ? P_WALK : P_STAND;
    g.appear = g.personAppear = 1.0f;
    g.own = 0.42f;
    const Body b = bodyOf(g, false);
    const Rgb gold{1.0f, 0.82f, 0.18f}, shirt{0.96f, 0.96f, 0.98f}, pants{0.16f, 0.24f, 0.5f};
    const float baseY = 0.82f;
    drawLegs(h, b, g, false, baseY, pants);
    drawUpperBody(h, b, g, armsFor(g, t), baseY, shirt);
    // Unmistakably you: a gold ring at the feet and a marker bobbing overhead.
    ring(h, g.px, 0.06f, g.pz, 0.42f, gold, 1.0f, 32);
    ring(h, g.px, 0.06f, g.pz, 0.47f, gold, 0.7f, 32);
    const float y = 1.98f + 0.05f * std::sin(t * 3.0f);
    h.wideLine(g.px - 0.14f, y + 0.18f, g.pz, g.px, y, g.pz, gold, 4.0f, 0.05f, 1.0f);
    h.wideLine(g.px + 0.14f, y + 0.18f, g.pz, g.px, y, g.pz, gold, 4.0f, 0.05f, 1.0f);
}

}  // namespace office
