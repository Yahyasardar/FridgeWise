// Pakistani home cooking, written by the team. TheMealDB has no Pakistani
// recipes (and only a handful of Indian ones), so these ship with the app and
// are suggested alongside the API's. They work offline, need no network and
// use the same shape as recipes.js: ingredient names use the words people
// type into their kitchen (daal, atta, mince…) so matching finds them.
//
// Ids start with "pk-" so recipeApi.js knows not to ask TheMealDB for them.
const r = (id, name, category, ingredients, instructions, tags = []) => ({
  id: 'pk-' + id, name, thumb: null, category, area: 'Pakistani', tags, youtube: null, source: null,
  ingredients: ingredients.map(([n, measure]) => ({ name: n, measure })),
  instructions: instructions.join('\n')
});

export const PAKISTANI_RECIPES = [
  r('chicken-karahi', 'Chicken Karahi', 'Chicken', [
    ['Chicken', '1 kg, on the bone'], ['Tomatoes', '500 g'], ['Ghee', '4 tbsp'], ['Garlic', '1 tbsp, crushed'], ['Ginger', '2 tbsp, cut into strips'],
    ['Green chillies', '4'], ['Red chilli powder', '1 tsp'], ['Cumin seeds', '1 tsp'], ['Black pepper', '1 tsp'], ['Salt', 'to taste'], ['Coriander', 'a handful']
  ], [
    'Heat the ghee in a karahi or wok and fry the chicken on high heat until it is no longer pink.',
    'Add the garlic and half the ginger and fry for 2 minutes.',
    'Add the tomatoes, halved, cover and cook for 10 minutes until soft. Pull off the skins and mash them in.',
    'Add the chilli powder, crushed cumin, black pepper and salt. Cook on high heat, stirring, until the oil separates.',
    'Add the green chillies and the rest of the ginger, cook 2 more minutes and finish with coriander. Serve with naan.'
  ], ['Curry', 'Karahi']),
  r('chicken-biryani', 'Chicken Biryani', 'Chicken', [
    ['Chicken', '1 kg'], ['Basmati rice', '500 g'], ['Onions', '3, sliced'], ['Tomatoes', '3'], ['Yoghurt', '250 g'], ['Potatoes', '2, optional'],
    ['Cooking oil', '1/2 cup'], ['Biryani masala', '1 packet or 3 tbsp'], ['Garlic', '1 tbsp'], ['Ginger', '1 tbsp'], ['Green chillies', '4'],
    ['Mint', 'a handful'], ['Coriander', 'a handful'], ['Salt', 'to taste'], ['Water', 'for boiling']
  ], [
    'Soak the rice for 30 minutes.',
    'Fry the onions in the oil until golden brown. Take out half for the top.',
    'Add the garlic, ginger and chicken and fry for 5 minutes. Add the tomatoes, biryani masala and yoghurt and cook until the chicken is tender and the oil separates. Add the potatoes now if using.',
    'Boil the rice in plenty of salted water until three-quarters done, then drain.',
    'Layer the rice over the chicken. Top with the fried onions, mint, coriander and chillies.',
    'Cover tightly and cook on the lowest heat (dum) for 15 minutes. Mix gently and serve with raita.'
  ], ['Rice']),
  r('aloo-gosht', 'Aloo Gosht', 'Lamb', [
    ['Mutton', '750 g'], ['Potatoes', '500 g'], ['Onions', '2'], ['Tomatoes', '2'], ['Yoghurt', '100 g'], ['Cooking oil', '1/2 cup'],
    ['Garlic', '1 tbsp'], ['Ginger', '1 tbsp'], ['Red chilli powder', '1 tsp'], ['Turmeric', '1/2 tsp'], ['Coriander powder', '1 tbsp'],
    ['Garam masala', '1 tsp'], ['Salt', 'to taste'], ['Water', '3 cups']
  ], [
    'Fry the sliced onions in the oil until golden.',
    'Add the mutton, garlic and ginger and fry until browned.',
    'Add the tomatoes, yoghurt and spices and cook until the oil separates.',
    'Add the water, cover and simmer until the meat is nearly tender, about 45 minutes (or 15 minutes in a pressure cooker).',
    'Add the potatoes in large pieces and cook until soft. Sprinkle garam masala and serve with roti or rice.'
  ], ['Curry']),
  r('nihari', 'Beef Nihari', 'Beef', [
    ['Beef', '1 kg, shank'], ['Onions', '1'], ['Atta', '3 tbsp, whole wheat flour'], ['Ghee', '1/2 cup'], ['Nihari masala', '3 tbsp'],
    ['Garlic', '1 tbsp'], ['Ginger', '2 tbsp, half in strips'], ['Lemons', '1'], ['Green chillies', '3'], ['Coriander', 'a handful'], ['Salt', 'to taste'], ['Water', '6 cups']
  ], [
    'Fry the sliced onion in the ghee until golden, then take it out.',
    'Fry the beef with the garlic, ginger and nihari masala for 5 minutes.',
    'Add the water, cover and cook on low heat for 4 to 6 hours (or 1 hour in a pressure cooker) until very tender.',
    'Mix the atta with a cup of water, stir it into the pot and cook 15 minutes more until thick.',
    'Serve topped with ginger strips, green chillies, coriander, the fried onion and a squeeze of lemon, with naan.'
  ], ['Curry', 'Slow cook']),
  r('qeema-matar', 'Qeema Matar', 'Beef', [
    ['Mince', '500 g'], ['Peas', '250 g'], ['Onions', '2'], ['Tomatoes', '2'], ['Yoghurt', '2 tbsp'], ['Cooking oil', '4 tbsp'], ['Garlic', '1 tbsp'],
    ['Ginger', '1 tbsp'], ['Red chilli powder', '1 tsp'], ['Turmeric', '1/2 tsp'], ['Garam masala', '1 tsp'], ['Green chillies', '2'], ['Coriander', 'a handful'], ['Salt', 'to taste']
  ], [
    'Fry the chopped onions in the oil until soft and golden.',
    'Add the garlic, ginger and mince and fry, breaking it up, until it is browned.',
    'Add the tomatoes, yoghurt and spices and cook until the oil separates.',
    'Add the peas and half a cup of water, cover and cook for 10 minutes.',
    'Finish with garam masala, green chillies and coriander. Serve with roti or paratha.'
  ]),
  r('chapli-kabab', 'Chapli Kabab', 'Beef', [
    ['Mince', '500 g, beef'], ['Onions', '1'], ['Tomatoes', '1'], ['Eggs', '1'], ['Besan', '2 tbsp, gram flour'], ['Green chillies', '2'],
    ['Coriander', 'a handful'], ['Pomegranate seeds', '1 tbsp, crushed (anardana)'], ['Coriander seeds', '1 tbsp, crushed'], ['Red chilli flakes', '1 tsp'],
    ['Cumin seeds', '1 tsp'], ['Salt', 'to taste'], ['Cooking oil', 'for shallow frying']
  ], [
    'Chop the onion, tomato, chillies and coriander finely and squeeze out the onion water.',
    'Mix everything except the oil with the mince and knead for a few minutes.',
    'Shape into thin, flat round kababs with wet hands.',
    'Shallow fry in hot oil for 3 to 4 minutes a side until crisp and cooked through. Serve with naan and raita.'
  ], ['BBQ', 'Street food']),
  r('shami-kabab', 'Shami Kabab', 'Beef', [
    ['Beef', '500 g, boneless'], ['Chana daal', '1/2 cup'], ['Onions', '1'], ['Eggs', '1'], ['Garlic', '6 cloves'], ['Ginger', '1 inch'],
    ['Whole spices', 'cloves, cinnamon, black cardamom'], ['Red chilli powder', '1 tsp'], ['Mint', 'a handful'], ['Green chillies', '2'],
    ['Salt', 'to taste'], ['Water', '3 cups'], ['Cooking oil', 'for frying']
  ], [
    'Boil the beef, chana daal, garlic, ginger and whole spices in the water until the meat is tender and the water has dried.',
    'Grind or mash it into a smooth mix.',
    'Mix in the chopped onion, mint, chillies and egg.',
    'Shape into round patties and shallow fry until golden on both sides. They also freeze well before frying.'
  ], ['Snack']),
  r('daal-chawal', 'Masoor Daal with Rice', 'Vegetarian', [
    ['Masoor daal', '1 cup, red lentils'], ['Basmati rice', '1.5 cups'], ['Onions', '1'], ['Tomatoes', '1'], ['Garlic', '4 cloves'],
    ['Turmeric', '1/2 tsp'], ['Red chilli powder', '1 tsp'], ['Cumin seeds', '1 tsp'], ['Ghee', '2 tbsp'], ['Coriander', 'a handful'], ['Salt', 'to taste'], ['Water', '4 cups']
  ], [
    'Wash the daal and boil it with the water, turmeric, chilli powder, tomato and salt until soft, about 20 minutes.',
    'Cook the rice separately.',
    'For the tarka, heat the ghee, fry the sliced onion and garlic until golden, then add the cumin seeds.',
    'Pour the tarka over the daal, add coriander, and serve with the rice.'
  ], ['Daal']),
  r('chana-daal', 'Chana Daal', 'Vegetarian', [
    ['Chana daal', '1 cup'], ['Onions', '1'], ['Tomatoes', '2'], ['Garlic', '1 tbsp'], ['Ginger', '1 tsp'], ['Turmeric', '1/2 tsp'],
    ['Red chilli powder', '1 tsp'], ['Cumin seeds', '1 tsp'], ['Cooking oil', '3 tbsp'], ['Coriander', 'a handful'], ['Salt', 'to taste'], ['Water', '4 cups']
  ], [
    'Soak the chana daal for an hour, then boil with the water, turmeric and salt until soft but holding shape.',
    'In another pan fry the onion, garlic and ginger, then add the tomatoes and chilli powder and cook to a thick masala.',
    'Stir in the daal and simmer 10 minutes. Finish with a cumin tarka and coriander. Serve with roti or rice.'
  ], ['Daal']),
  r('chana-pulao', 'Chana Pulao', 'Vegetarian', [
    ['Basmati rice', '2 cups'], ['Chickpeas', '1 tin or 1 cup boiled'], ['Onions', '1'], ['Tomatoes', '1'], ['Cooking oil', '4 tbsp'],
    ['Cumin seeds', '1 tsp'], ['Whole spices', 'bay leaf, cloves, black pepper'], ['Garlic', '1 tsp'], ['Green chillies', '2'], ['Salt', 'to taste'], ['Water', '3.5 cups']
  ], [
    'Soak the rice for 30 minutes.',
    'Fry the sliced onion in the oil until golden, then add the cumin and whole spices.',
    'Add the garlic, tomato and chickpeas and cook for 5 minutes.',
    'Add the water and salt, bring to the boil, then add the drained rice.',
    'When the water is nearly gone, cover and cook on low heat for 10 minutes. Serve with raita.'
  ], ['Rice']),
  r('aloo-palak', 'Aloo Palak', 'Vegetarian', [
    ['Spinach', '1 bunch'], ['Potatoes', '3'], ['Onions', '1'], ['Tomatoes', '1'], ['Garlic', '4 cloves'], ['Green chillies', '2'],
    ['Cumin seeds', '1 tsp'], ['Red chilli powder', '1/2 tsp'], ['Turmeric', '1/4 tsp'], ['Cooking oil', '3 tbsp'], ['Salt', 'to taste']
  ], [
    'Wash and chop the spinach. Cut the potatoes into cubes.',
    'Fry the cumin, onion and garlic in the oil until soft.',
    'Add the tomato and spices, then the potatoes, and cook covered for 10 minutes.',
    'Add the spinach and chillies and cook uncovered until the potatoes are soft and the water has dried. Serve with roti.'
  ], ['Sabzi']),
  r('bhindi-masala', 'Bhindi Masala', 'Vegetarian', [
    ['Okra', '500 g'], ['Onions', '2'], ['Tomatoes', '2'], ['Cooking oil', '4 tbsp'], ['Garlic', '1 tsp'], ['Red chilli powder', '1 tsp'],
    ['Turmeric', '1/4 tsp'], ['Coriander powder', '1 tsp'], ['Green chillies', '2'], ['Lemons', '1/2, for juice'], ['Salt', 'to taste']
  ], [
    'Wash the okra and dry it completely, then cut into pieces.',
    'Fry the okra in half the oil until no longer sticky, then take it out.',
    'Fry the sliced onions in the rest of the oil, add the garlic, tomatoes and spices and cook to a masala.',
    'Add the okra back with the chillies, cook 5 minutes uncovered and finish with lemon juice. Serve with roti.'
  ], ['Sabzi']),
  r('aloo-gobi', 'Aloo Gobi', 'Vegetarian', [
    ['Cauliflower', '1'], ['Potatoes', '2'], ['Onions', '1'], ['Tomatoes', '2'], ['Cooking oil', '4 tbsp'], ['Cumin seeds', '1 tsp'],
    ['Garlic', '1 tsp'], ['Ginger', '1 tsp'], ['Turmeric', '1/2 tsp'], ['Red chilli powder', '1 tsp'], ['Coriander', 'a handful'], ['Salt', 'to taste']
  ], [
    'Cut the cauliflower into florets and the potatoes into cubes.',
    'Fry the cumin and onion in the oil, then add the garlic, ginger, tomatoes and spices.',
    'Add the potatoes and cauliflower, stir to coat, cover and cook on low heat for 15 to 20 minutes until tender.',
    'Finish with coriander and serve with roti.'
  ], ['Sabzi']),
  r('baingan-bharta', 'Baingan Bharta', 'Vegetarian', [
    ['Aubergine', '2 large'], ['Onions', '1'], ['Tomatoes', '2'], ['Garlic', '4 cloves'], ['Green chillies', '2'], ['Cooking oil', '3 tbsp'],
    ['Cumin seeds', '1 tsp'], ['Red chilli powder', '1/2 tsp'], ['Coriander', 'a handful'], ['Salt', 'to taste']
  ], [
    'Roast the aubergines over a flame or under the grill until the skin is black and the inside is soft. Peel and mash.',
    'Fry the cumin, onion and garlic in the oil until golden.',
    'Add the tomatoes, chilli powder and salt and cook until soft.',
    'Stir in the mashed aubergine and chillies and cook 5 minutes. Finish with coriander.'
  ], ['Sabzi']),
  r('mix-sabzi', 'Mixed Vegetable Sabzi', 'Vegetarian', [
    ['Potatoes', '2'], ['Carrots', '2'], ['Peas', '1 cup'], ['Cauliflower', '1/2'], ['Capsicum', '1'], ['Onions', '1'], ['Tomatoes', '2'],
    ['Cooking oil', '4 tbsp'], ['Cumin seeds', '1 tsp'], ['Turmeric', '1/2 tsp'], ['Red chilli powder', '1 tsp'], ['Garam masala', '1/2 tsp'], ['Salt', 'to taste']
  ], [
    'Chop all the vegetables into similar-sized pieces.',
    'Fry the cumin and onion in the oil, then add the tomatoes and spices and cook to a masala.',
    'Add the potatoes and carrots first, cover and cook 8 minutes, then add the rest.',
    'Cook until everything is tender, sprinkle garam masala and serve with roti.'
  ], ['Sabzi']),
  r('anda-curry', 'Anda Curry', 'Vegetarian', [
    ['Eggs', '6'], ['Onions', '2'], ['Tomatoes', '2'], ['Yoghurt', '2 tbsp'], ['Cooking oil', '4 tbsp'], ['Garlic', '1 tsp'], ['Ginger', '1 tsp'],
    ['Red chilli powder', '1 tsp'], ['Turmeric', '1/2 tsp'], ['Garam masala', '1/2 tsp'], ['Coriander', 'a handful'], ['Salt', 'to taste'], ['Water', '1 cup']
  ], [
    'Hard boil the eggs, peel them and make a few small cuts in each.',
    'Fry the onions in the oil until golden, add the garlic and ginger, then the tomatoes, yoghurt and spices.',
    'Cook until the oil separates, add the water and simmer 5 minutes.',
    'Add the eggs and simmer 5 more minutes. Finish with garam masala and coriander. Serve with rice or paratha.'
  ], ['Curry']),
  r('anda-paratha', 'Masala Omelette with Paratha', 'Breakfast', [
    ['Eggs', '3'], ['Onions', '1 small'], ['Tomatoes', '1'], ['Green chillies', '1'], ['Coriander', 'a little'], ['Atta', '1 cup, whole wheat flour'],
    ['Ghee', '3 tbsp'], ['Red chilli powder', 'a pinch'], ['Salt', 'to taste'], ['Water', 'to knead']
  ], [
    'Knead the atta with water and a pinch of salt into a soft dough and rest it for 15 minutes.',
    'Roll a ball of dough out, spread ghee, fold and roll again. Cook on a hot tawa with ghee until golden on both sides.',
    'Beat the eggs with the chopped onion, tomato, chilli, coriander, chilli powder and salt.',
    'Cook the omelette in a little ghee and serve with the hot paratha and chai.'
  ], ['Breakfast']),
  r('halwa-puri-chanay', 'Chanay (for Halwa Puri)', 'Vegetarian', [
    ['Chickpeas', '2 cups boiled'], ['Onions', '1'], ['Tomatoes', '2'], ['Cooking oil', '4 tbsp'], ['Garlic', '1 tsp'], ['Ginger', '1 tsp'],
    ['Chana masala', '2 tbsp'], ['Turmeric', '1/2 tsp'], ['Green chillies', '2'], ['Coriander', 'a handful'], ['Salt', 'to taste'], ['Water', '1.5 cups']
  ], [
    'Fry the onion in the oil until golden, add the garlic and ginger.',
    'Add the tomatoes and spices and cook to a thick masala.',
    'Add the chickpeas and water and simmer 15 minutes, mashing a few chickpeas to thicken the gravy.',
    'Finish with chillies and coriander. Serve with puri or naan.'
  ], ['Breakfast']),
  r('chicken-pulao', 'Yakhni Chicken Pulao', 'Chicken', [
    ['Chicken', '750 g'], ['Basmati rice', '2.5 cups'], ['Onions', '2'], ['Yoghurt', '1/2 cup'], ['Cooking oil', '1/2 cup'], ['Garlic', '1 whole bulb'],
    ['Ginger', '2 inches'], ['Whole spices', 'coriander seeds, fennel, cloves, cinnamon, black cardamom'], ['Green chillies', '3'], ['Salt', 'to taste'], ['Water', '6 cups']
  ], [
    'Make the yakhni: boil the chicken with the water, garlic, ginger and whole spices tied in a cloth for 30 minutes. Keep the stock.',
    'Soak the rice for 30 minutes.',
    'Fry the sliced onions in the oil until golden, add the chicken and yoghurt and fry 5 minutes.',
    'Add 4 cups of the stock with salt and chillies, bring to the boil and add the rice.',
    'When the water is nearly gone, cover and steam on low heat for 12 minutes.'
  ], ['Rice']),
  r('fish-fry', 'Lahori Fish Fry', 'Seafood', [
    ['Fish', '500 g, boneless pieces'], ['Besan', '1/2 cup, gram flour'], ['Lemons', '1'], ['Garlic', '1 tsp'], ['Ginger', '1 tsp'],
    ['Ajwain', '1 tsp (carom seeds)'], ['Red chilli powder', '1 tsp'], ['Turmeric', '1/2 tsp'], ['Salt', 'to taste'], ['Cooking oil', 'for frying']
  ], [
    'Marinate the fish in the lemon juice, garlic, ginger and salt for 15 minutes.',
    'Mix the besan, ajwain and spices with a little water into a thick batter.',
    'Coat the fish and deep fry in hot oil until crisp and golden.',
    'Serve hot with lemon wedges and mint chutney.'
  ], ['Street food']),
  r('kadhi-pakora', 'Kadhi Pakora', 'Vegetarian', [
    ['Yoghurt', '500 g'], ['Besan', '1 cup, gram flour'], ['Onions', '1'], ['Potatoes', '1'], ['Turmeric', '1 tsp'], ['Red chilli powder', '1 tsp'],
    ['Cumin seeds', '1 tsp'], ['Curry leaves', 'a few'], ['Dried red chillies', '3'], ['Cooking oil', 'for frying'], ['Salt', 'to taste'], ['Water', '5 cups']
  ], [
    'For the kadhi, whisk the yoghurt with half the besan, turmeric, chilli powder, salt and the water. Simmer on low heat for 40 minutes, stirring often.',
    'For the pakoras, mix the rest of the besan with sliced onion, grated potato, salt and a little water. Deep fry spoonfuls until golden.',
    'Add the pakoras to the kadhi and simmer 5 minutes.',
    'Top with a tarka of cumin, curry leaves and dried chillies fried in oil. Serve with rice.'
  ], ['Curry'])
];

export const isLocalRecipe = (id) => String(id).startsWith('pk-');
export const localRecipe = (id) => PAKISTANI_RECIPES.find((x) => x.id === id) || null;
