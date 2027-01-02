import { Box, ButtonBase, Typography } from "@mui/material";
import { formatCount } from "../geo";
import { KindIcon } from "../kinds";

// Gode steder at begynde, når man ikke leder efter noget bestemt.
const ideas: [type: string, title: string, text: string][] = [
  ["Runesten", "Runesten", "Vikingernes egne ord i sten"],
  ["Borg/Voldsted", "Voldsteder", "Her lå middelalderens borge"],
  ["Slot eller palæ", "Slotte og palæer", "Fra Kronborg til byens adelspalæer"],
  ["Rundkirke", "Rundkirker", "Middelalderens runde kirker"],
  ["Langhøj", "Langhøje", "Stenalderens lange gravhøje"],
  ["Skibssætning", "Skibssætninger", "Sten rejst i form som et skib"],
  ["Helleristning/billedsten", "Helleristninger", "Skibe, hjul og figurer i klippen"],
  ["Mølle", "Møller", "Drevet af vind og vand"],
  ["Hulvej", "Hulveje", "Slidt ned af hjul og hove"],
  ["Fyr", "Fyr", "Har vist skibe vej langs kysten"],
  ["Ødekirke", "Ødekirker", "Kirker, der blev forladt"],
  ["Genforeningssten", "Genforeningssten", "Minder om 1920 over hele landet"],
];

export function Explore({ types, onType }: { types: { name: string; count: number }[]; onType: (type: string) => void }) {
  const counts = new Map(types.map((t) => [t.name, t.count]));
  return (
    <Box sx={{ pb: 2 }}>
      <Typography sx={{ px: 2.5, pb: 1 }}>Hver prik er et sted. Zoom ind, hvor du er nysgerrig, så bliver fortidsminder til firkanter, fredede bygninger til huse og kirker til kors. Eller begynd her:</Typography>
      <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
        {ideas.filter(([type]) => counts.has(type)).map(([type, title, text]) => (
          <li key={type}>
            <ButtonBase onClick={() => onType(type)} sx={{ width: "100%", textAlign: "left", justifyContent: "flex-start", gap: 1.75, px: 2.5, py: 1.25, minHeight: 60, "&:hover": { bgcolor: "background.hover" }, "&:focus-visible": { outlineOffset: -3 } }}>
              <Box sx={{ color: "primary.main", display: "flex" }}><KindIcon type={type} size={34} /></Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="h2" component="span" sx={{ fontSize: 20, display: "block" }}>{title}</Typography>
                <Typography variant="body2" color="text.secondary">{text}</Typography>
              </Box>
              <Typography variant="body2">{formatCount(counts.get(type) ?? 0)}</Typography>
            </ButtonBase>
          </li>
        ))}
      </Box>
    </Box>
  );
}
