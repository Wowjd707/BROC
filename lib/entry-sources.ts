/**
 * The water sources and waste disposal routes an entry can be recorded
 * against. One list for the entry drawers and for site data requests
 * (lib/site-request-core.ts), so a contact is never asked for a source the
 * entry form would not accept.
 */

// Each source is a withdrawal, a discharge or on-site reuse (lib/water-core.ts
// classifies them; consumption = withdrawal − discharge). The labels say which.
export const WATER_ENTRY_SOURCES: { value: string; label: string }[] = [
  { value: 'municipal_consumption',  label: 'Withdrawal — municipal supply' },
  { value: 'groundwater',            label: 'Withdrawal — groundwater' },
  { value: 'surface_water',          label: 'Withdrawal — surface water' },
  { value: 'stormwater',             label: 'Withdrawal — rainwater / stormwater collected' },
  { value: 'municipal_discharge',    label: 'Discharge — to municipal sewer' },
  { value: 'treated_discharge',      label: 'Discharge — treated effluent' },
  { value: 'recycled_water',         label: 'Recycled / reused on site' },
];

export const WASTE_DISPOSAL_METHODS: Record<string, { value: string; label: string }[]> = {
  non_hazardous: [
    { value: 'non_hazardous_recycled',           label: 'Recycled — mixed' },
    { value: 'non_hazardous_recycled_metals',    label: 'Recycled — metals' },
    { value: 'non_hazardous_recycled_paper',     label: 'Recycled — paper / cardboard' },
    { value: 'non_hazardous_recycled_plastics',  label: 'Recycled — plastics' },
    { value: 'non_hazardous_landfilled',          label: 'Landfilled' },
    { value: 'non_hazardous_incinerated_energy',  label: 'Incinerated (with energy recovery)' },
    { value: 'non_hazardous_incinerated',         label: 'Incinerated (no energy recovery)' },
    { value: 'non_hazardous_composted',           label: 'Composted' },
    { value: 'non_hazardous_other',               label: 'Other' },
  ],
  hazardous: [
    { value: 'hazardous_treated',    label: 'Treated / Neutralized' },
    { value: 'hazardous_incinerated', label: 'Incinerated' },
    { value: 'hazardous_landfilled',  label: 'Landfilled (permitted)' },
    { value: 'hazardous_other',       label: 'Other' },
  ],
};
