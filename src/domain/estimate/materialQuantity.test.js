import assert from "node:assert/strict";
import { materialQuantity, materialQuoteQuantity, estimateMaterialCost, estimateRentalEquipmentCost, estimateRentalEquipmentCost } from "./materialQuantity.js";
assert.equal(materialQuantity({ quantity: 120 }), 120);
assert.equal(materialQuantity({ quantity: 120, materialQuantity: 1000 }), 1000);
assert.equal(materialQuantity({ quantity: 120, materialQuantity: 0 }), 0);
assert.equal(materialQuantity({ quantity: 120, materialQuantity: null }), 120);

assert.equal(materialQuantity({ quantity: 120, purchasePackage: { unit: "REEL", size: 1000 } }), 1000);
assert.equal(materialQuoteQuantity({ quantity: 120, purchasePackage: { unit: "REEL", size: 1000 } }), 1);
assert.equal(materialQuantity({ quantity: 125, purchasePackage: { unit: "STICK", size: 10 } }), 130);
assert.equal(materialQuoteQuantity({ quantity: 35, purchasePackage: { unit: "BOX", size: 50 } }), 1);
assert.equal(materialQuantity({ quantity: 120, purchasePackage: { unit: "REEL", size: 0 } }), 120);

const rental = { itemType: "Rental Equipment", quantity: 2, rentalDays: 3, materialUnitCost: 350, deliveryFee: 150, pickupFee: 150 };
assert.equal(estimateMaterialCost(rental), 0);
assert.equal(estimateRentalEquipmentCost(rental), 2250);
const catRental = {itemType:"Rental Equipment",quantity:1,rentalDays:1,materialUnitCost:185,deliveryFee:175,pickupFee:175,environmentalFeePercent:2,equipmentCoveragePercent:15,rentalTaxPercent:9.75};
assert.equal(estimateRentalEquipmentCost(catRental), 621.68);
assert.equal(estimateRentalEquipmentCost(rental), 2250);
assert.equal(estimateRentalEquipmentCost({...rental, quantity:1}), 1200);
assert.equal(estimateRentalEquipmentCost({...rental, rentalDays:1}), 850);
assert.equal(estimateRentalEquipmentCost({...rental, deliveryFee:0, pickupFee:0}), 2100);
assert.equal(estimateRentalEquipmentCost(JSON.parse(JSON.stringify(rental))), 2250);
assert.equal(estimateMaterialCost({quantity:120, materialQuantity:1000, materialUnitCost:1.5}), 1500);

assert.equal(estimateRentalEquipmentCost({itemType:"Rental Equipment",quantity:"",rentalDays:"",materialUnitCost:"",deliveryFee:"",pickupFee:""}),0);
assert.equal(estimateRentalEquipmentCost({itemType:"Rental Equipment",quantity:2,rentalDays:"",materialUnitCost:350}),0);
