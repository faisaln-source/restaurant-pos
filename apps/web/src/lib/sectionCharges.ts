export interface SectionCharge {
  floorSection: string;
  label: string;
  amount: number;
  isPercent: boolean;
  isActive: boolean;
}

export function sectionChargeTotal(charges: SectionCharge[], subtotal: number, floorSection?: string | null) {
  return charges.filter(charge => charge.isActive && charge.floorSection === floorSection)
    .reduce((total, charge) => total + (charge.isPercent ? subtotal * Number(charge.amount) / 100 : Number(charge.amount)), 0);
}
