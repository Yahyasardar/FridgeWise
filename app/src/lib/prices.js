// F47: rough PKR price range for one usual pack of each catalogue item
// (the pack size in catalog.js). Team estimates from Karachi/Lahore retail
// prices, late 2026. Shown only as "about Rs X–Y (estimate)", never as a
// real price, and admins will edit this table without redeploying (F64).
// The Product Owner reviews it (SRS Q88).
export const PRICES = {
  milk: [230, 300], yoghurt: [180, 260], eggs: [360, 450], butter: [600, 750], cheese: [650, 900],
  paneer: [450, 600], cream: [250, 330], raita: [150, 220], 'milk-powder': [950, 1300],
  chicken: [700, 950], beef: [1400, 1800], mutton: [2600, 3200], mince: [750, 1000], fish: [700, 1100],
  'frozen-chicken': [900, 1200], 'frozen-parathas': [350, 480], samosas: [450, 650],
  onions: [150, 250], potatoes: [180, 300], tomatoes: [150, 300], garlic: [150, 250], ginger: [150, 250],
  'green-chillies': [60, 120], spinach: [40, 80], okra: [120, 200], cauliflower: [80, 150], cabbage: [80, 150],
  carrots: [60, 120], peas: [150, 250], aubergine: [80, 150], cucumber: [60, 120], capsicum: [100, 180],
  lemons: [60, 150], bananas: [180, 300], apples: [300, 450], oranges: [200, 350], mangoes: [250, 450],
  guava: [100, 180], dates: [500, 900], coriander: [20, 50], mint: [20, 50],
  bread: [180, 250], naan: [100, 160], kulcha: [100, 160], rusks: [150, 250],
  basmati: [1800, 2600], rice: [1300, 1800], oats: [450, 650], vermicelli: [100, 160], pasta: [250, 400],
  noodles: [300, 400], masoor: [300, 400], moong: [350, 450], 'chana-daal': [300, 420], chickpeas: [300, 420],
  'kidney-beans': [250, 350], atta: [1100, 1500], maida: [140, 200], besan: [250, 350], sugar: [300, 360],
  salt: [60, 100], 'red-chilli': [250, 400], turmeric: [150, 250], cumin: [200, 300], 'garam-masala': [200, 300],
  'biryani-masala': [100, 150], 'black-pepper': [250, 400], 'cooking-oil': [2600, 3200], ghee: [550, 700],
  'olive-oil': [1300, 1900], ketchup: [400, 550], 'chilli-sauce': [200, 300], mayonnaise: [400, 550],
  pickle: [450, 700], jam: [350, 500], honey: [800, 1400], tea: [450, 650], coffee: [600, 900],
  'green-tea': [250, 400], juice: [300, 420], 'soft-drink': [180, 250], water: [80, 120], lassi: [120, 180],
  biscuits: [50, 120], crisps: [50, 100], nimko: [200, 300], chocolate: [100, 250], mithai: [500, 900],
  'ice-cream': [500, 800]
};
