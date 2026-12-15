(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Apps4KidsSteppingStonesEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SUPPORTED_DOMAINS = Object.freeze([
    "02_numbers_quantities",
    "04_shapes_spatial",
    "05_colors_measurement",
  ]);

  const TIER_CONFIG = Object.freeze({
    1: Object.freeze({
      tier: 1,
      rows: 4,
      stonesPerRow: 2,
      idleHintMs: 12000,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 6000,
      padWobbleMs: 9000,
      padSinkMs: 13500,
      padSplashPenaltyMs: 0,
    }),
    2: Object.freeze({
      tier: 2,
      rows: 4,
      stonesPerRow: 3,
      idleHintMs: 10500,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 5000,
      padWobbleMs: 7500,
      padSinkMs: 11500,
      padSplashPenaltyMs: 2000,
    }),
    3: Object.freeze({
      tier: 3,
      rows: 5,
      stonesPerRow: 3,
      idleHintMs: 9000,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 4500,
      padWobbleMs: 6000,
      padSinkMs: 9500,
      padSplashPenaltyMs: 2000,
    }),
    4: Object.freeze({
      tier: 4,
      rows: 5,
      stonesPerRow: 3,
      idleHintMs: 7500,
      maxRetriesBeforeHint: 2,
      postHintGraceMs: 4000,
      padWobbleMs: 5000,
      padSinkMs: 8000,
      padSplashPenaltyMs: 2000,
    }),
  });

  const SHAPE_CLUE_VARIANTS = Object.freeze({
    "shape-2d-circle": Object.freeze([
      Object.freeze({ ruleId: "shape_round", promptKey: "trail_shape_round", clueText: "Round shape!", ambiguousWith: ["shape-2d-circle", "shape-2d-oval", "shape-3d-sphere", "shape-2d-semicircle"] }),
      Object.freeze({ ruleId: "shape_circle_wheel", promptKey: "trail_shape_circle_wheel", clueText: "Wheels are...", ambiguousWith: ["shape-2d-circle", "shape-2d-oval", "shape-3d-sphere"] }),
      Object.freeze({ ruleId: "shape_circle_clock", promptKey: "trail_shape_circle_clock", clueText: "Wall clocks are...", ambiguousWith: ["shape-2d-circle", "shape-2d-oval", "shape-3d-sphere"] }),
      Object.freeze({ ruleId: "shape_circle_coin", promptKey: "trail_shape_circle_coin", clueText: "Coins are...", ambiguousWith: ["shape-2d-circle", "shape-2d-oval", "shape-3d-sphere"] }),
    ]),
    "shape-2d-triangle": Object.freeze([
      Object.freeze({ ruleId: "shape_3_sides", promptKey: "trail_shape_3_sides", clueText: "Three sides!", ambiguousWith: ["shape-2d-triangle", "shape-3d-pyramid", "shape-3d-cone"] }),
      Object.freeze({ ruleId: "shape_triangle_pizza", promptKey: "trail_shape_triangle_pizza", clueText: "Pizza slices are...", ambiguousWith: ["shape-2d-triangle", "shape-3d-pyramid", "shape-3d-cone"] }),
      Object.freeze({ ruleId: "shape_triangle_roof", promptKey: "trail_shape_triangle_roof", clueText: "House roofs are...", ambiguousWith: ["shape-2d-triangle", "shape-3d-pyramid"] }),
      Object.freeze({ ruleId: "shape_triangle_sail", promptKey: "trail_shape_triangle_sail", clueText: "Sailboat sails are...", ambiguousWith: ["shape-2d-triangle", "shape-3d-pyramid"] }),
    ]),
    "shape-2d-square": Object.freeze([
      Object.freeze({ ruleId: "shape_4_equal_sides", promptKey: "trail_shape_4_equal_sides", clueText: "Four equal sides!", ambiguousWith: ["shape-2d-square", "shape-3d-cube"] }),
      Object.freeze({ ruleId: "shape_square_window", promptKey: "trail_shape_square_window", clueText: "Windowpanes are...", ambiguousWith: ["shape-2d-square", "shape-2d-rectangle", "shape-3d-cube"] }),
      Object.freeze({ ruleId: "shape_square_checker", promptKey: "trail_shape_square_checker", clueText: "Checker tiles are...", ambiguousWith: ["shape-2d-square", "shape-3d-cube"] }),
      Object.freeze({ ruleId: "shape_square_cracker", promptKey: "trail_shape_square_cracker", clueText: "Crackers are...", ambiguousWith: ["shape-2d-square", "shape-2d-rectangle", "shape-3d-cube"] }),
    ]),
    "shape-2d-rectangle": Object.freeze([
      Object.freeze({ ruleId: "shape_rectangle", promptKey: "trail_shape_rectangle", clueText: "Two long, two short!", ambiguousWith: ["shape-2d-rectangle", "shape-3d-rectangular-prism"] }),
      Object.freeze({ ruleId: "shape_rectangle_door", promptKey: "trail_shape_rectangle_door", clueText: "Doors are...", ambiguousWith: ["shape-2d-rectangle", "shape-3d-rectangular-prism"] }),
      Object.freeze({ ruleId: "shape_rectangle_book", promptKey: "trail_shape_rectangle_book", clueText: "Storybooks are...", ambiguousWith: ["shape-2d-rectangle", "shape-2d-square", "shape-3d-rectangular-prism"] }),
      Object.freeze({ ruleId: "shape_rectangle_ruler", promptKey: "trail_shape_rectangle_ruler", clueText: "Rulers are...", ambiguousWith: ["shape-2d-rectangle", "shape-3d-rectangular-prism"] }),
    ]),
    "shape-2d-star": Object.freeze([
      Object.freeze({ ruleId: "shape_star", promptKey: "trail_shape_star", clueText: "Shines in the sky!", ambiguousWith: ["shape-2d-star"] }),
      Object.freeze({ ruleId: "shape_star_points", promptKey: "trail_shape_star_points", clueText: "Five pointy tips!", ambiguousWith: ["shape-2d-star"] }),
      Object.freeze({ ruleId: "shape_star_twinkle", promptKey: "trail_shape_star_twinkle", clueText: "Twinkles at night!", ambiguousWith: ["shape-2d-star"] }),
    ]),
    "shape-2d-heart": Object.freeze([
      Object.freeze({ ruleId: "shape_heart", promptKey: "trail_shape_heart", clueText: "Means love!", ambiguousWith: ["shape-2d-heart"] }),
      Object.freeze({ ruleId: "shape_heart_valentine", promptKey: "trail_shape_heart_valentine", clueText: "Valentine shape!", ambiguousWith: ["shape-2d-heart"] }),
      Object.freeze({ ruleId: "shape_heart_hugs", promptKey: "trail_shape_heart_hugs", clueText: "Hugs and kisses!", ambiguousWith: ["shape-2d-heart"] }),
    ]),
    "shape-2d-oval": Object.freeze([
      Object.freeze({ ruleId: "shape_oval", promptKey: "trail_shape_oval", clueText: "Eggs are...", ambiguousWith: ["shape-2d-oval", "shape-2d-circle"] }),
      Object.freeze({ ruleId: "shape_oval_stretched", promptKey: "trail_shape_oval_stretched", clueText: "Stretched round!", ambiguousWith: ["shape-2d-oval", "shape-2d-circle"] }),
      Object.freeze({ ruleId: "shape_oval_football", promptKey: "trail_shape_oval_football", clueText: "Footballs are...", ambiguousWith: ["shape-2d-oval", "shape-2d-circle"] }),
    ]),
    "shape-2d-diamond": Object.freeze([
      Object.freeze({ ruleId: "shape_diamond", promptKey: "trail_shape_diamond", clueText: "Kites are...", ambiguousWith: ["shape-2d-diamond"] }),
      Object.freeze({ ruleId: "shape_diamond_jewel", promptKey: "trail_shape_diamond_jewel", clueText: "Sparkling jewel!", ambiguousWith: ["shape-2d-diamond"] }),
      Object.freeze({ ruleId: "shape_diamond_baseball", promptKey: "trail_shape_diamond_baseball", clueText: "Baseball field!", ambiguousWith: ["shape-2d-diamond"] }),
    ]),
    "shape-2d-pentagon": Object.freeze([
      Object.freeze({ ruleId: "shape_5_sides", promptKey: "trail_shape_5_sides", clueText: "Five sides!", ambiguousWith: ["shape-2d-pentagon"] }),
      Object.freeze({ ruleId: "shape_pentagon_house", promptKey: "trail_shape_pentagon_house", clueText: "Five-sided house!", ambiguousWith: ["shape-2d-pentagon"] }),
      Object.freeze({ ruleId: "shape_pentagon_plate", promptKey: "trail_shape_pentagon_plate", clueText: "Home plate shape!", ambiguousWith: ["shape-2d-pentagon"] }),
    ]),
    "shape-2d-hexagon": Object.freeze([
      Object.freeze({ ruleId: "shape_6_sides", promptKey: "trail_shape_6_sides", clueText: "Six sides!", ambiguousWith: ["shape-2d-hexagon"] }),
      Object.freeze({ ruleId: "shape_hexagon_honeycomb", promptKey: "trail_shape_hexagon_honeycomb", clueText: "Honeycombs are...", ambiguousWith: ["shape-2d-hexagon"] }),
      Object.freeze({ ruleId: "shape_hexagon_bolt", promptKey: "trail_shape_hexagon_bolt", clueText: "Six-sided nut!", ambiguousWith: ["shape-2d-hexagon"] }),
    ]),
    "shape-2d-octagon": Object.freeze([
      Object.freeze({ ruleId: "shape_8_sides", promptKey: "trail_shape_8_sides", clueText: "Eight sides!", ambiguousWith: ["shape-2d-octagon"] }),
      Object.freeze({ ruleId: "shape_octagon_stop", promptKey: "trail_shape_octagon_stop", clueText: "Stop signs are...", ambiguousWith: ["shape-2d-octagon"] }),
      Object.freeze({ ruleId: "shape_octagon_sign", promptKey: "trail_shape_octagon_sign", clueText: "Eight-sided sign!", ambiguousWith: ["shape-2d-octagon"] }),
    ]),
    "shape-2d-crescent": Object.freeze([
      Object.freeze({ ruleId: "shape_crescent", promptKey: "trail_shape_crescent", clueText: "Moon sliver!", ambiguousWith: ["shape-2d-crescent"] }),
      Object.freeze({ ruleId: "shape_crescent_banana", promptKey: "trail_shape_crescent_banana", clueText: "Curved banana!", ambiguousWith: ["shape-2d-crescent"] }),
      Object.freeze({ ruleId: "shape_crescent_night", promptKey: "trail_shape_crescent_night", clueText: "Night moon!", ambiguousWith: ["shape-2d-crescent"] }),
    ]),
    "shape-3d-sphere": Object.freeze([
      Object.freeze({ ruleId: "shape_sphere", promptKey: "trail_shape_sphere", clueText: "Balls are...", ambiguousWith: ["shape-3d-sphere", "shape-2d-circle"] }),
      Object.freeze({ ruleId: "shape_sphere_globe", promptKey: "trail_shape_sphere_globe", clueText: "Globes are...", ambiguousWith: ["shape-3d-sphere", "shape-2d-circle"] }),
      Object.freeze({ ruleId: "shape_sphere_marble", promptKey: "trail_shape_sphere_marble", clueText: "Marbles are...", ambiguousWith: ["shape-3d-sphere", "shape-2d-circle"] }),
    ]),
    "shape-3d-cube": Object.freeze([
      Object.freeze({ ruleId: "shape_cube", promptKey: "trail_shape_cube", clueText: "Boxes are...", ambiguousWith: ["shape-3d-cube", "shape-2d-square", "shape-3d-rectangular-prism"] }),
      Object.freeze({ ruleId: "shape_cube_dice", promptKey: "trail_shape_cube_dice", clueText: "Dice are...", ambiguousWith: ["shape-3d-cube", "shape-2d-square"] }),
      Object.freeze({ ruleId: "shape_cube_block", promptKey: "trail_shape_cube_block", clueText: "Toy blocks are...", ambiguousWith: ["shape-3d-cube", "shape-2d-square"] }),
    ]),
    "shape-3d-cone": Object.freeze([
      Object.freeze({ ruleId: "shape_cone", promptKey: "trail_shape_cone", clueText: "Pointy hats are...", ambiguousWith: ["shape-3d-cone", "shape-2d-triangle"] }),
      Object.freeze({ ruleId: "shape_cone_hat", promptKey: "trail_shape_cone_hat", clueText: "Birthday hats are...", ambiguousWith: ["shape-3d-cone", "shape-2d-triangle"] }),
      Object.freeze({ ruleId: "shape_cone_funnel", promptKey: "trail_shape_cone_funnel", clueText: "Funnels are...", ambiguousWith: ["shape-3d-cone"] }),
    ]),
    "shape-3d-cylinder": Object.freeze([
      Object.freeze({ ruleId: "shape_cylinder", promptKey: "trail_shape_cylinder", clueText: "Soup cans are...", ambiguousWith: ["shape-3d-cylinder"] }),
      Object.freeze({ ruleId: "shape_cylinder_drum", promptKey: "trail_shape_cylinder_drum", clueText: "Drums are...", ambiguousWith: ["shape-3d-cylinder"] }),
      Object.freeze({ ruleId: "shape_cylinder_cup", promptKey: "trail_shape_cylinder_cup", clueText: "Cups are...", ambiguousWith: ["shape-3d-cylinder"] }),
    ]),
  });

  const SHAPE_ATTRIBUTE_RULES = Object.freeze(
    Object.fromEntries(
      Object.entries(SHAPE_CLUE_VARIANTS).map(([k, list]) => [k, list[0]])
    )
  );

  const COLOR_CLUE_VARIANTS = Object.freeze({
    "color-red": Object.freeze([
      Object.freeze({ ruleId: "color_red", promptKey: "trail_color_red", clueText: "Fire trucks are...", ambiguousWith: ["color-red"] }),
      Object.freeze({ ruleId: "color_red_strawberry", promptKey: "trail_color_red_strawberry", clueText: "Strawberries are...", ambiguousWith: ["color-red", "color-green"] }),
      Object.freeze({ ruleId: "color_red_ladybug", promptKey: "trail_color_red_ladybug", clueText: "Ladybugs are...", ambiguousWith: ["color-red", "color-black"] }),
      Object.freeze({ ruleId: "color_red_stopsign", promptKey: "trail_color_red_stopsign", clueText: "Stop signs are...", ambiguousWith: ["color-red"] }),
      Object.freeze({ ruleId: "color_red_cherry", promptKey: "trail_color_red_cherry", clueText: "Cherries are...", ambiguousWith: ["color-red"] }),
      Object.freeze({ ruleId: "color_red_tomato", promptKey: "trail_color_red_tomato", clueText: "Tomatoes are...", ambiguousWith: ["color-red", "color-green"] }),
      Object.freeze({ ruleId: "color_red_apple", promptKey: "trail_color_red_apple", clueText: "Apples are...", ambiguousWith: ["color-red", "color-green", "color-yellow"] }),
      Object.freeze({ ruleId: "color_red_crab", promptKey: "trail_color_red_crab", clueText: "Crabs are...", ambiguousWith: ["color-red", "color-orange"] }),
      Object.freeze({ ruleId: "color_red_ketchup", promptKey: "trail_color_red_ketchup", clueText: "Ketchup is...", ambiguousWith: ["color-red"] }),
      Object.freeze({ ruleId: "color_red_santa", promptKey: "trail_color_red_santa", clueText: "Santa's suit is...", ambiguousWith: ["color-red", "color-white"] }),
    ]),
    "color-blue": Object.freeze([
      Object.freeze({ ruleId: "color_blue", promptKey: "trail_color_blue", clueText: "The sky is...", ambiguousWith: ["color-blue"] }),
      Object.freeze({ ruleId: "color_blue_ocean", promptKey: "trail_color_blue_ocean", clueText: "The ocean is...", ambiguousWith: ["color-blue"] }),
      Object.freeze({ ruleId: "color_blue_blueberry", promptKey: "trail_color_blue_blueberry", clueText: "Raindrops are...", ambiguousWith: ["color-blue", "color-white"] }),
      Object.freeze({ ruleId: "color_blue_whale", promptKey: "trail_color_blue_whale", clueText: "Whales are...", ambiguousWith: ["color-blue", "color-gray"] }),
      Object.freeze({ ruleId: "color_blue_jeans", promptKey: "trail_color_blue_jeans", clueText: "Denim jeans are...", ambiguousWith: ["color-blue"] }),
      Object.freeze({ ruleId: "color_blue_pool", promptKey: "trail_color_blue_pool", clueText: "Pool water is...", ambiguousWith: ["color-blue"] }),
      Object.freeze({ ruleId: "color_blue_jay", promptKey: "trail_color_blue_jay", clueText: "Peacocks are...", ambiguousWith: ["color-blue", "color-green"] }),
      Object.freeze({ ruleId: "color_blue_lake", promptKey: "trail_color_blue_lake", clueText: "Lakes are...", ambiguousWith: ["color-blue"] }),
      Object.freeze({ ruleId: "color_blue_dolphin", promptKey: "trail_color_blue_dolphin", clueText: "Dolphins are...", ambiguousWith: ["color-blue", "color-gray"] }),
      Object.freeze({ ruleId: "color_blue_wave", promptKey: "trail_color_blue_wave", clueText: "Ocean waves are...", ambiguousWith: ["color-blue", "color-white"] }),
    ]),
    "color-yellow": Object.freeze([
      Object.freeze({ ruleId: "color_yellow", promptKey: "trail_color_yellow", clueText: "The sun is...", ambiguousWith: ["color-yellow"] }),
      Object.freeze({ ruleId: "color_yellow_banana", promptKey: "trail_color_yellow_banana", clueText: "Bananas are...", ambiguousWith: ["color-yellow", "color-green"] }),
      Object.freeze({ ruleId: "color_yellow_duck", promptKey: "trail_color_yellow_duck", clueText: "Rubber ducks are...", ambiguousWith: ["color-yellow"] }),
      Object.freeze({ ruleId: "color_yellow_bus", promptKey: "trail_color_yellow_bus", clueText: "School buses are...", ambiguousWith: ["color-yellow", "color-orange"] }),
      Object.freeze({ ruleId: "color_yellow_lemon", promptKey: "trail_color_yellow_lemon", clueText: "Lemons are...", ambiguousWith: ["color-yellow"] }),
      Object.freeze({ ruleId: "color_yellow_corn", promptKey: "trail_color_yellow_corn", clueText: "Corn is...", ambiguousWith: ["color-yellow"] }),
      Object.freeze({ ruleId: "color_yellow_sunflower", promptKey: "trail_color_yellow_sunflower", clueText: "Sunflowers are...", ambiguousWith: ["color-yellow", "color-brown"] }),
      Object.freeze({ ruleId: "color_yellow_bee", promptKey: "trail_color_yellow_bee", clueText: "Bumblebees are...", ambiguousWith: ["color-yellow", "color-black"] }),
      Object.freeze({ ruleId: "color_yellow_butter", promptKey: "trail_color_yellow_butter", clueText: "Butter is...", ambiguousWith: ["color-yellow", "color-white"] }),
      Object.freeze({ ruleId: "color_yellow_chick", promptKey: "trail_color_yellow_chick", clueText: "Baby chicks are...", ambiguousWith: ["color-yellow"] }),
    ]),
    "color-green": Object.freeze([
      Object.freeze({ ruleId: "color_green", promptKey: "trail_color_green", clueText: "Grass is...", ambiguousWith: ["color-green"] }),
      Object.freeze({ ruleId: "color_green_frog", promptKey: "trail_color_green_frog", clueText: "Frogs are...", ambiguousWith: ["color-green", "color-brown"] }),
      Object.freeze({ ruleId: "color_green_tree", promptKey: "trail_color_green_tree", clueText: "Tree leaves are...", ambiguousWith: ["color-green", "color-orange", "color-yellow", "color-brown"] }),
      Object.freeze({ ruleId: "color_green_broccoli", promptKey: "trail_color_green_broccoli", clueText: "Broccoli is...", ambiguousWith: ["color-green"] }),
      Object.freeze({ ruleId: "color_green_peas", promptKey: "trail_color_green_peas", clueText: "Peas are...", ambiguousWith: ["color-green"] }),
      Object.freeze({ ruleId: "color_green_turtle", promptKey: "trail_color_green_turtle", clueText: "Turtles are...", ambiguousWith: ["color-green", "color-brown"] }),
      Object.freeze({ ruleId: "color_green_lime", promptKey: "trail_color_green_lime", clueText: "Limes are...", ambiguousWith: ["color-green"] }),
      Object.freeze({ ruleId: "color_green_pickle", promptKey: "trail_color_green_pickle", clueText: "Pickles are...", ambiguousWith: ["color-green"] }),
      Object.freeze({ ruleId: "color_green_cactus", promptKey: "trail_color_green_cactus", clueText: "Cacti are...", ambiguousWith: ["color-green"] }),
      Object.freeze({ ruleId: "color_green_clover", promptKey: "trail_color_green_clover", clueText: "Clovers are...", ambiguousWith: ["color-green"] }),
    ]),
    "color-orange": Object.freeze([
      Object.freeze({ ruleId: "color_orange", promptKey: "trail_color_orange", clueText: "Pumpkins are...", ambiguousWith: ["color-orange"] }),
      Object.freeze({ ruleId: "color_orange_carrot", promptKey: "trail_color_orange_carrot", clueText: "Carrots are...", ambiguousWith: ["color-orange"] }),
      Object.freeze({ ruleId: "color_orange_cone", promptKey: "trail_color_orange_cone", clueText: "Traffic cones are...", ambiguousWith: ["color-orange", "color-red"] }),
      Object.freeze({ ruleId: "color_orange_basketball", promptKey: "trail_color_orange_basketball", clueText: "Basketballs are...", ambiguousWith: ["color-orange", "color-brown"] }),
      Object.freeze({ ruleId: "color_orange_tiger", promptKey: "trail_color_orange_tiger", clueText: "Tigers are...", ambiguousWith: ["color-orange", "color-black"] }),
      Object.freeze({ ruleId: "color_orange_goldfish", promptKey: "trail_color_orange_goldfish", clueText: "Goldfish are...", ambiguousWith: ["color-orange", "color-yellow"] }),
      Object.freeze({ ruleId: "color_orange_tangerine", promptKey: "trail_color_orange_tangerine", clueText: "Tangerines are...", ambiguousWith: ["color-orange"] }),
      Object.freeze({ ruleId: "color_orange_fox", promptKey: "trail_color_orange_fox", clueText: "Foxes are...", ambiguousWith: ["color-orange", "color-red", "color-brown"] }),
      Object.freeze({ ruleId: "color_orange_peach", promptKey: "trail_color_orange_peach", clueText: "Peaches are...", ambiguousWith: ["color-orange", "color-pink", "color-yellow"] }),
      Object.freeze({ ruleId: "color_orange_clementine", promptKey: "trail_color_orange_clementine", clueText: "Clementines are...", ambiguousWith: ["color-orange"] }),
    ]),
    "color-purple": Object.freeze([
      Object.freeze({ ruleId: "color_purple", promptKey: "trail_color_purple", clueText: "Grapes are...", ambiguousWith: ["color-purple", "color-green", "color-red"] }),
      Object.freeze({ ruleId: "color_purple_eggplant", promptKey: "trail_color_purple_eggplant", clueText: "Eggplants are...", ambiguousWith: ["color-purple"] }),
      Object.freeze({ ruleId: "color_purple_plum", promptKey: "trail_color_purple_plum", clueText: "Plums are...", ambiguousWith: ["color-purple"] }),
      Object.freeze({ ruleId: "color_purple_lavender", promptKey: "trail_color_purple_lavender", clueText: "Lavender is...", ambiguousWith: ["color-purple"] }),
      Object.freeze({ ruleId: "color_purple_lilac", promptKey: "trail_color_purple_lilac", clueText: "Lilacs are...", ambiguousWith: ["color-purple"] }),
      Object.freeze({ ruleId: "color_purple_violet", promptKey: "trail_color_purple_violet", clueText: "Violets are...", ambiguousWith: ["color-purple", "color-blue"] }),
      Object.freeze({ ruleId: "color_purple_jelly", promptKey: "trail_color_purple_jelly", clueText: "Grape jelly is...", ambiguousWith: ["color-purple"] }),
      Object.freeze({ ruleId: "color_purple_amethyst", promptKey: "trail_color_purple_amethyst", clueText: "Amethysts are...", ambiguousWith: ["color-purple"] }),
      Object.freeze({ ruleId: "color_purple_beet", promptKey: "trail_color_purple_beet", clueText: "Beets are...", ambiguousWith: ["color-purple", "color-red"] }),
      Object.freeze({ ruleId: "color_purple_iris", promptKey: "trail_color_purple_iris", clueText: "Irises are...", ambiguousWith: ["color-purple", "color-blue"] }),
    ]),
    "color-pink": Object.freeze([
      Object.freeze({ ruleId: "color_pink", promptKey: "trail_color_pink", clueText: "Flamingos are...", ambiguousWith: ["color-pink"] }),
      Object.freeze({ ruleId: "color_pink_cottoncandy", promptKey: "trail_color_pink_cottoncandy", clueText: "Cotton candy is...", ambiguousWith: ["color-pink", "color-blue"] }),
      Object.freeze({ ruleId: "color_pink_bubblegum", promptKey: "trail_color_pink_bubblegum", clueText: "Bubblegum is...", ambiguousWith: ["color-pink"] }),
      Object.freeze({ ruleId: "color_pink_pig", promptKey: "trail_color_pink_pig", clueText: "Pigs are...", ambiguousWith: ["color-pink"] }),
      Object.freeze({ ruleId: "color_pink_tongue", promptKey: "trail_color_pink_tongue", clueText: "Tongues are...", ambiguousWith: ["color-pink", "color-red"] }),
      Object.freeze({ ruleId: "color_pink_eraser", promptKey: "trail_color_pink_eraser", clueText: "Erasers are...", ambiguousWith: ["color-pink"] }),
      Object.freeze({ ruleId: "color_pink_blossom", promptKey: "trail_color_pink_blossom", clueText: "Cherry blossoms are...", ambiguousWith: ["color-pink", "color-white"] }),
      Object.freeze({ ruleId: "color_pink_milk", promptKey: "trail_color_pink_milk", clueText: "Berry milk is...", ambiguousWith: ["color-pink"] }),
      Object.freeze({ ruleId: "color_pink_ham", promptKey: "trail_color_pink_ham", clueText: "Ham is...", ambiguousWith: ["color-pink"] }),
      Object.freeze({ ruleId: "color_pink_shrimp", promptKey: "trail_color_pink_shrimp", clueText: "Shrimp are...", ambiguousWith: ["color-pink", "color-orange"] }),
    ]),
    "color-brown": Object.freeze([
      Object.freeze({ ruleId: "color_brown", promptKey: "trail_color_brown", clueText: "Teddy bears are...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_chocolate", promptKey: "trail_color_brown_chocolate", clueText: "Chocolate is...", ambiguousWith: ["color-brown", "color-white"] }),
      Object.freeze({ ruleId: "color_brown_trunk", promptKey: "trail_color_brown_trunk", clueText: "Tree trunks are...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_mud", promptKey: "trail_color_brown_mud", clueText: "Mud is...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_acorn", promptKey: "trail_color_brown_acorn", clueText: "Acorns are...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_cocoa", promptKey: "trail_color_brown_cocoa", clueText: "Hot cocoa is...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_pretzel", promptKey: "trail_color_brown_pretzel", clueText: "Pretzels are...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_pinecone", promptKey: "trail_color_brown_pinecone", clueText: "Pinecones are...", ambiguousWith: ["color-brown"] }),
      Object.freeze({ ruleId: "color_brown_peanut", promptKey: "trail_color_brown_peanut", clueText: "Peanuts are...", ambiguousWith: ["color-brown", "color-yellow"] }),
      Object.freeze({ ruleId: "color_brown_wood", promptKey: "trail_color_brown_wood", clueText: "Wood is...", ambiguousWith: ["color-brown"] }),
    ]),
    "color-white": Object.freeze([
      Object.freeze({ ruleId: "color_white", promptKey: "trail_color_white", clueText: "Snow is...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_cloud", promptKey: "trail_color_white_cloud", clueText: "Fluffy clouds are...", ambiguousWith: ["color-white", "color-gray"] }),
      Object.freeze({ ruleId: "color_white_milk", promptKey: "trail_color_white_milk", clueText: "Milk is...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_snowman", promptKey: "trail_color_white_snowman", clueText: "Snowmen are...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_polarbear", promptKey: "trail_color_white_polarbear", clueText: "Polar bears are...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_teeth", promptKey: "trail_color_white_teeth", clueText: "Teeth are...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_cotton", promptKey: "trail_color_white_cotton", clueText: "Cotton balls are...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_marshmallow", promptKey: "trail_color_white_marshmallow", clueText: "Marshmallows are...", ambiguousWith: ["color-white"] }),
      Object.freeze({ ruleId: "color_white_sheep", promptKey: "trail_color_white_sheep", clueText: "Sheep are...", ambiguousWith: ["color-white", "color-black"] }),
      Object.freeze({ ruleId: "color_white_sugar", promptKey: "trail_color_white_sugar", clueText: "Sugar is...", ambiguousWith: ["color-white"] }),
    ]),
    "color-black": Object.freeze([
      Object.freeze({ ruleId: "color_black", promptKey: "trail_color_black", clueText: "Night skies are...", ambiguousWith: ["color-black", "color-blue"] }),
      Object.freeze({ ruleId: "color_black_tire", promptKey: "trail_color_black_tire", clueText: "Car tires are...", ambiguousWith: ["color-black", "color-gray"] }),
      Object.freeze({ ruleId: "color_black_crow", promptKey: "trail_color_black_crow", clueText: "Crows are...", ambiguousWith: ["color-black"] }),
      Object.freeze({ ruleId: "color_black_bat", promptKey: "trail_color_black_bat", clueText: "Bats are...", ambiguousWith: ["color-black", "color-brown"] }),
      Object.freeze({ ruleId: "color_black_coal", promptKey: "trail_color_black_coal", clueText: "Coal is...", ambiguousWith: ["color-black"] }),
      Object.freeze({ ruleId: "color_black_shadow", promptKey: "trail_color_black_shadow", clueText: "Shadows are...", ambiguousWith: ["color-black", "color-gray"] }),
      Object.freeze({ ruleId: "color_black_spider", promptKey: "trail_color_black_spider", clueText: "Spiders are...", ambiguousWith: ["color-black", "color-brown"] }),
      Object.freeze({ ruleId: "color_black_panther", promptKey: "trail_color_black_panther", clueText: "Panthers are...", ambiguousWith: ["color-black"] }),
      Object.freeze({ ruleId: "color_black_skunk", promptKey: "trail_color_black_skunk", clueText: "Skunks are...", ambiguousWith: ["color-black", "color-white"] }),
      Object.freeze({ ruleId: "color_black_raven", promptKey: "trail_color_black_raven", clueText: "Ravens are...", ambiguousWith: ["color-black"] }),
    ]),
    "color-gray": Object.freeze([
      Object.freeze({ ruleId: "color_gray", promptKey: "trail_color_gray", clueText: "Rain clouds are...", ambiguousWith: ["color-gray", "color-white"] }),
      Object.freeze({ ruleId: "color_gray_elephant", promptKey: "trail_color_gray_elephant", clueText: "Elephants are...", ambiguousWith: ["color-gray"] }),
      Object.freeze({ ruleId: "color_gray_pebble", promptKey: "trail_color_gray_pebble", clueText: "Pebbles are...", ambiguousWith: ["color-gray", "color-brown"] }),
      Object.freeze({ ruleId: "color_gray_koala", promptKey: "trail_color_gray_koala", clueText: "Koalas are...", ambiguousWith: ["color-gray"] }),
      Object.freeze({ ruleId: "color_gray_rhino", promptKey: "trail_color_gray_rhino", clueText: "Rhinos are...", ambiguousWith: ["color-gray"] }),
      Object.freeze({ ruleId: "color_gray_hippo", promptKey: "trail_color_gray_hippo", clueText: "Hippos are...", ambiguousWith: ["color-gray"] }),
      Object.freeze({ ruleId: "color_gray_shark", promptKey: "trail_color_gray_shark", clueText: "Sharks are...", ambiguousWith: ["color-gray", "color-blue"] }),
      Object.freeze({ ruleId: "color_gray_mouse", promptKey: "trail_color_gray_mouse", clueText: "Mice are...", ambiguousWith: ["color-gray", "color-white", "color-brown"] }),
      Object.freeze({ ruleId: "color_gray_smoke", promptKey: "trail_color_gray_smoke", clueText: "Smoke is...", ambiguousWith: ["color-gray", "color-white"] }),
      Object.freeze({ ruleId: "color_gray_sidewalk", promptKey: "trail_color_gray_sidewalk", clueText: "Sidewalks are...", ambiguousWith: ["color-gray"] }),
    ]),
  });

  const COLOR_ASSOCIATION_RULES = Object.freeze(
    Object.fromEntries(
      Object.entries(COLOR_CLUE_VARIANTS).map(([k, list]) => [k, list[0]])
    )
  );

  const NUMBER_FACT_CLUES = Object.freeze({
    1: Object.freeze([
      Object.freeze({ ruleId: "num_fact_1_nose", promptKey: "trail_num_fact_1_nose", clueText: "How many noses?" }),
    ]),
    2: Object.freeze([
      Object.freeze({ ruleId: "num_fact_2_eyes", promptKey: "trail_num_fact_2_eyes", clueText: "How many eyes?" }),
      Object.freeze({ ruleId: "num_fact_2_bike", promptKey: "trail_num_fact_2_bike", clueText: "Wheels on a bike!" }),
    ]),
    3: Object.freeze([
      Object.freeze({ ruleId: "num_fact_3_trike", promptKey: "trail_num_fact_3_trike", clueText: "Wheels on a trike!" }),
      Object.freeze({ ruleId: "num_fact_3_triangle", promptKey: "trail_num_fact_3_triangle", clueText: "Sides on a triangle!" }),
    ]),
    4: Object.freeze([
      Object.freeze({ ruleId: "num_fact_4_dog", promptKey: "trail_num_fact_4_dog", clueText: "Legs on a dog!" }),
      Object.freeze({ ruleId: "num_fact_4_car", promptKey: "trail_num_fact_4_car", clueText: "Wheels on a car!" }),
    ]),
    5: Object.freeze([
      Object.freeze({ ruleId: "num_fact_5_hand", promptKey: "trail_num_fact_5_hand", clueText: "Fingers on one hand!" }),
      Object.freeze({ ruleId: "num_fact_5_star", promptKey: "trail_num_fact_5_star", clueText: "Points on a star!" }),
    ]),
    6: Object.freeze([
      Object.freeze({ ruleId: "num_fact_6_bug", promptKey: "trail_num_fact_6_bug", clueText: "Legs on a bug!" }),
    ]),
    8: Object.freeze([
      Object.freeze({ ruleId: "num_fact_8_spider", promptKey: "trail_num_fact_8_spider", clueText: "Legs on a spider!" }),
    ]),
    10: Object.freeze([
      Object.freeze({ ruleId: "num_fact_10_hands", promptKey: "trail_num_fact_10_hands", clueText: "Fingers on two hands!" }),
    ]),
  });

  function createSeededRng(seed) {
    let s;
    if (seed === undefined || seed === null) {
      s = 1;
    } else if (typeof seed === "number") {
      s = seed >>> 0;
    } else {
      const str = String(seed);
      let hash = 2166136261;
      for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      s = hash >>> 0;
    }
    if (s === 0) s = 1;

    return function rng() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const CONCEPT_WORD_TO_NUMBER = Object.freeze({
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    sixteen: 16,
    seventeen: 17,
    eighteen: 18,
    nineteen: 19,
    twenty: 20,
  });

  const CONCEPT_ORDINAL_TO_NUMBER = Object.freeze({
    first: 1,
    "1st": 1,
    second: 2,
    "2nd": 2,
    third: 3,
    "3rd": 3,
    fourth: 4,
    "4th": 4,
    fifth: 5,
    "5th": 5,
    sixth: 6,
    "6th": 6,
    seventh: 7,
    "7th": 7,
    eighth: 8,
    "8th": 8,
    ninth: 9,
    "9th": 9,
    tenth: 10,
    "10th": 10,
  });

  function normalizeConceptText(raw) {
    return String(raw || "")
      .toLowerCase()
      .replace(/\b(five|ten)[\s-]+frame(s)?\b/g, " ")
      .replace(/[^a-z0-9\s]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractOrdinalFromText(raw) {
    const tokens = normalizeConceptText(raw).split(" ").filter(Boolean);
    for (const tok of tokens) {
      if (Object.prototype.hasOwnProperty.call(CONCEPT_ORDINAL_TO_NUMBER, tok)) {
        return CONCEPT_ORDINAL_TO_NUMBER[tok];
      }
    }
    return null;
  }

  function extractNumberFromText(raw) {
    const cleaned = normalizeConceptText(raw);
    if (!cleaned) return null;
    const tokens = cleaned.split(" ");
    for (const tok of tokens) {
      if (/^\d+$/.test(tok)) {
        const n = parseInt(tok, 10);
        if (n >= 0 && n <= 20) return n;
      }
      if (Object.prototype.hasOwnProperty.call(CONCEPT_WORD_TO_NUMBER, tok)) {
        return CONCEPT_WORD_TO_NUMBER[tok];
      }
    }
    return null;
  }

  function getCanonicalConceptKey(item) {
    if (!item || typeof item !== "object") return "";

    const ordinalSources = [item.spoken_text, item.label, item.display_token, item.id];
    for (const src of ordinalSources) {
      const ord = extractOrdinalFromText(src);
      if (ord !== null) return `ord:${ord}`;
    }

    if (typeof item.display_token === "string" && /^\d+$/.test(item.display_token.trim())) {
      const n = parseInt(item.display_token.trim(), 10);
      if (n >= 0 && n <= 20) return `num:${n}`;
    }

    const textSources = [item.spoken_text, item.label];
    for (const src of textSources) {
      const n = extractNumberFromText(src);
      if (n !== null) return `num:${n}`;
    }

    if (typeof item.id === "string") {
      const idMatch = item.id.toLowerCase().match(/(?:^|[-_])(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)$/);
      if (idMatch) {
        const tok = idMatch[1];
        if (/^\d+$/.test(tok)) {
          const n = parseInt(tok, 10);
          if (n >= 0 && n <= 20) return `num:${n}`;
        } else if (Object.prototype.hasOwnProperty.call(CONCEPT_WORD_TO_NUMBER, tok)) {
          return `num:${CONCEPT_WORD_TO_NUMBER[tok]}`;
        }
      }
    }

    if (Array.isArray(item.accepted_utterances)) {
      for (const utt of item.accepted_utterances) {
        const n = extractNumberFromText(utt);
        if (n !== null) return `num:${n}`;
      }
    }

    const spokenNorm = normalizeConceptText(item.spoken_text);
    if (spokenNorm) return `concept:${spokenNorm}`;

    const labelNorm = normalizeConceptText(item.label);
    if (labelNorm) return `concept:${labelNorm}`;

    if (typeof item.id === "string") {
      const prefixMatch = item.id.toLowerCase().match(/^(?:color|shape-2d|shape-3d|letter)-([a-z0-9-]+)$/);
      if (prefixMatch) {
        const cleanedId = normalizeConceptText(prefixMatch[1]);
        if (cleanedId) return `concept:${cleanedId}`;
      }
    }

    return "";
  }

  function extractCanonicalNumber(item) {
    const key = getCanonicalConceptKey(item);
    const m = key.match(/^num:(\d+)$/);
    return m ? parseInt(m[1], 10) : null;
  }

  function normalizeUtteranceSet(item) {
    const out = new Set();
    if (!item || !Array.isArray(item.accepted_utterances)) return out;
    for (const u of item.accepted_utterances) {
      const norm = String(u || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ");
      if (norm) out.add(norm);
    }
    return out;
  }

  function isConfusablePair(itemA, itemB) {
    if (!itemA || !itemB) return false;
    if (itemA.id === itemB.id) return true;

    const confA = Array.isArray(itemA.confusable_with) ? itemA.confusable_with : [];
    const confB = Array.isArray(itemB.confusable_with) ? itemB.confusable_with : [];
    if (confA.includes(itemB.id) || confB.includes(itemA.id)) return true;

    const conceptA = getCanonicalConceptKey(itemA);
    const conceptB = getCanonicalConceptKey(itemB);
    if (conceptA && conceptB && conceptA === conceptB) return true;

    const setA = normalizeUtteranceSet(itemA);
    const setB = normalizeUtteranceSet(itemB);
    for (const u of setA) {
      if (setB.has(u)) return true;
    }
    return false;
  }

  function normalizeDomainKey(domain) {
    return String(domain || "")
      .trim()
      .toLowerCase()
      .replace(/^\d+_/, "");
  }

  function filterItemsForSession(items, domains, tier) {
    if (!Array.isArray(items)) return [];
    const allowedDomains =
      Array.isArray(domains) && domains.length > 0
        ? new Set(domains.map(normalizeDomainKey))
        : new Set(SUPPORTED_DOMAINS.map(normalizeDomainKey));
    const maxTier = Number(tier) || 1;

    return items.filter((item) => {
      if (!item || !item.id) return false;
      if (!Array.isArray(item.accepted_utterances) || item.accepted_utterances.length === 0) {
        return false;
      }
      const itemDomain = normalizeDomainKey(item.domain || item.domain_id);
      if (itemDomain && !allowedDomains.has(itemDomain)) return false;
      const itemTier = Number(item.tier || 1);
      if (itemTier > maxTier) return false;
      return true;
    });
  }

  function shuffleArray(arr, rng) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function classifyStoneCategory(item) {
    if (!item || typeof item !== "object") return "other";
    const idKey = String(item.id || "").toLowerCase();
    if (Object.prototype.hasOwnProperty.call(COLOR_CLUE_VARIANTS, idKey) || idKey.startsWith("color-")) {
      return "color";
    }
    if (Object.prototype.hasOwnProperty.call(SHAPE_CLUE_VARIANTS, idKey) || idKey.startsWith("shape-")) {
      return "shape";
    }
    if (extractCanonicalNumber(item) !== null) {
      return "number";
    }
    const dom = normalizeDomainKey(item.domain || item.domain_id);
    if (dom === "colors_measurement") return "color_other";
    if (dom === "shapes_spatial") return "shape_other";
    if (dom === "numbers_quantities") return "number_other";
    return dom || "other";
  }

  function countDistinctCategoryInPool(sessionItems, category) {
    if (!Array.isArray(sessionItems) || sessionItems.length === 0) return 0;
    const seen = new Set();
    for (const it of sessionItems) {
      if (classifyStoneCategory(it) === category) {
        const key = getCanonicalConceptKey(it) || String(it.id || "");
        if (key) seen.add(key);
      }
    }
    return seen.size;
  }

  function buildRowRule(stones, options) {
    const opts = options || {};
    const rng = typeof opts.rng === "function" ? opts.rng : Math.random;
    const tier = Number(opts.tier || 1);
    const sessionItems = Array.isArray(opts.sessionItems) ? opts.sessionItems : [];
    const recentClueKeys = opts.recentClueKeys instanceof Set ? opts.recentClueKeys : null;

    if (!Array.isArray(stones) || stones.length === 0) {
      throw new Error("buildRowRule requires a non-empty stones array");
    }

    const candidates = [];

    // 1. Numbers: bigger / biggest / smaller / smallest / after-N / before-N / between-A-and-B
    //    ONLY when ALL stones in the row are numeric with distinct values
    const numEntries = stones.map((s) => ({ stone: s, num: extractCanonicalNumber(s.item) }));
    const allNumeric = numEntries.every((e) => e.num !== null);
    if (allNumeric && stones.length >= 2) {
      const uniqueNums = new Set(numEntries.map((e) => e.num));
      if (uniqueNums.size === stones.length) {
        const sorted = numEntries.slice().sort((a, b) => a.num - b.num);
        const minEntry = sorted[0];
        const maxEntry = sorted[sorted.length - 1];

        candidates.push({
          ruleId: "num_bigger",
          promptKey: "trail_num_bigger",
          clueText: "Bigger number!",
          audioSequence: ["prompt:trail_num_bigger"],
          targetItemId: maxEntry.stone.itemId,
          domain: "02_numbers_quantities",
        });
        candidates.push({
          ruleId: "num_smaller",
          promptKey: "trail_num_smaller",
          clueText: "Smaller number!",
          audioSequence: ["prompt:trail_num_smaller"],
          targetItemId: minEntry.stone.itemId,
          domain: "02_numbers_quantities",
        });

        if (stones.length >= 3) {
          candidates.push({
            ruleId: "num_biggest",
            promptKey: "trail_num_biggest",
            clueText: "Biggest number!",
            audioSequence: ["prompt:trail_num_biggest"],
            targetItemId: maxEntry.stone.itemId,
            domain: "02_numbers_quantities",
          });
          candidates.push({
            ruleId: "num_smallest",
            promptKey: "trail_num_smallest",
            clueText: "Smallest number!",
            audioSequence: ["prompt:trail_num_smallest"],
            targetItemId: minEntry.stone.itemId,
            domain: "02_numbers_quantities",
          });
        }

        // Tier 1+: real-world preschool quantity facts (exact unique integer match)
        for (const e of numEntries) {
          const factList = NUMBER_FACT_CLUES[e.num];
          if (Array.isArray(factList)) {
            for (const fact of factList) {
              candidates.push({
                ruleId: fact.ruleId,
                promptKey: fact.promptKey,
                clueText: fact.clueText,
                audioSequence: ["prompt:" + fact.promptKey],
                targetItemId: e.stone.itemId,
                domain: "02_numbers_quantities",
              });
            }
          }
        }

        // Tier 1+: "After N!" ; Tier 2+: "Before N!" ; Tier 3+: "One more/less than N!"
        if (sessionItems.length > 0) {
          for (const e of numEntries) {
            if (e.num >= 1) {
              const prevItem = sessionItems.find(
                (it) => it && it.id && extractCanonicalNumber(it) === e.num - 1
              );
              if (prevItem) {
                candidates.push({
                  ruleId: "num_after",
                  promptKey: "trail_num_after",
                  clueText: "After " + (e.num - 1) + "!",
                  audioSequence: ["prompt:trail_num_after", "item:" + prevItem.id],
                  targetItemId: e.stone.itemId,
                  domain: "02_numbers_quantities",
                });
                if (tier >= 3) {
                  candidates.push({
                    ruleId: "num_plus_one",
                    promptKey: "trail_num_plus_one",
                    clueText: "One more than " + (e.num - 1) + "!",
                    audioSequence: ["prompt:trail_num_plus_one", "item:" + prevItem.id],
                    targetItemId: e.stone.itemId,
                    domain: "02_numbers_quantities",
                  });
                }
              }
            }
            if (tier >= 2) {
              const nextItem = sessionItems.find(
                (it) => it && it.id && extractCanonicalNumber(it) === e.num + 1
              );
              if (nextItem) {
                candidates.push({
                  ruleId: "num_before",
                  promptKey: "trail_num_before",
                  clueText: "Before " + (e.num + 1) + "!",
                  audioSequence: ["prompt:trail_num_before", "item:" + nextItem.id],
                  targetItemId: e.stone.itemId,
                  domain: "02_numbers_quantities",
                });
                if (tier >= 3) {
                  candidates.push({
                    ruleId: "num_minus_one",
                    promptKey: "trail_num_minus_one",
                    clueText: "One less than " + (e.num + 1) + "!",
                    audioSequence: ["prompt:trail_num_minus_one", "item:" + nextItem.id],
                    targetItemId: e.stone.itemId,
                    domain: "02_numbers_quantities",
                  });
                }
              }
            }
          }
        }

        if (tier >= 3 && sorted.length === 3) {
          const low = sorted[0];
          const mid = sorted[1];
          const high = sorted[2];
          candidates.push({
            ruleId: "num_between",
            promptKey: "trail_num_between",
            clueText: "Between " + low.num + " and " + high.num + "!",
            audioSequence: [
              "prompt:trail_num_between",
              "item:" + low.stone.itemId,
              "prompt:trail_and",
              "item:" + high.stone.itemId,
            ],
            targetItemId: mid.stone.itemId,
            domain: "02_numbers_quantities",
          });
        }
      }
    }

    const rowItemIds = stones.map((s) => String(s.itemId || "").toLowerCase());
    const allShapes = stones.every((s) => classifyStoneCategory(s.item) === "shape");
    const allColors = stones.every((s) => classifyStoneCategory(s.item) === "color");
    const allowMixedShapes =
      !allShapes && sessionItems.length > 0 && countDistinctCategoryInPool(sessionItems, "shape") < stones.length;
    const allowMixedColors =
      !allColors && sessionItems.length > 0 && countDistinctCategoryInPool(sessionItems, "color") < stones.length;

    // 2. Shapes: multi-variant attribute & object clues with strict same-category & anti-ambiguity guards
    if (allShapes || allowMixedShapes) {
      for (const s of stones) {
        const idKey = String(s.itemId || "").toLowerCase();
        const variants = SHAPE_CLUE_VARIANTS[idKey];
        if (!variants) continue;
        for (const shapeRule of variants) {
          const ambigSet = new Set(shapeRule.ambiguousWith || [idKey]);
          const matchCount = rowItemIds.filter((rid) => ambigSet.has(rid)).length;
          if (matchCount === 1) {
            candidates.push({
              ruleId: shapeRule.ruleId,
              promptKey: shapeRule.promptKey,
              clueText: shapeRule.clueText,
              audioSequence: ["prompt:" + shapeRule.promptKey],
              targetItemId: s.itemId,
              domain: "04_shapes_spatial",
            });
          }
        }
      }
    }

    // 3. Colors: multi-variant real-world association clues with strict same-category & anti-ambiguity guards
    if (allColors || allowMixedColors) {
      for (const s of stones) {
        const idKey = String(s.itemId || "").toLowerCase();
        const variants = COLOR_CLUE_VARIANTS[idKey];
        if (!variants) continue;
        for (const colorRule of variants) {
          const ambigSet = new Set(colorRule.ambiguousWith || [idKey]);
          const matchCount = rowItemIds.filter((rid) => ambigSet.has(rid)).length;
          if (matchCount === 1) {
            candidates.push({
              ruleId: colorRule.ruleId,
              promptKey: colorRule.promptKey,
              clueText: colorRule.clueText,
              audioSequence: ["prompt:" + colorRule.promptKey],
              targetItemId: s.itemId,
              domain: "05_colors_measurement",
            });
          }
        }
      }
    }

    if (candidates.length > 0) {
      let pool = candidates;
      if (recentClueKeys && recentClueKeys.size > 0) {
        const freshPair = candidates.filter(
          (c) => !recentClueKeys.has(c.targetItemId + "::" + c.promptKey) && !recentClueKeys.has(c.promptKey)
        );
        if (freshPair.length > 0) {
          pool = freshPair;
        } else {
          const freshItemKey = candidates.filter(
            (c) => !recentClueKeys.has(c.targetItemId + "::" + c.promptKey)
          );
          if (freshItemKey.length > 0) pool = freshItemKey;
        }
      }
      const idx = Math.floor(rng() * pool.length);
      return pool[idx];
    }

    // 4. Deterministic fallback: direct spoken clue
    const fallbackIdx = Math.floor(rng() * stones.length);
    const target = stones[fallbackIdx];
    const spoken = (target.item && (target.item.spoken_text || target.item.label)) || target.itemId;
    return {
      ruleId: "direct_hop",
      promptKey: "trail_hop_to",
      clueText: "Hop to " + spoken + "!",
      audioSequence: ["prompt:trail_hop_to", "item:" + target.itemId],
      targetItemId: target.itemId,
      domain: (target.item && (target.item.domain || target.item.domain_id)) || "",
    };
  }

  function createSteppingStonesEngine(options) {
    const opts = options || {};
    const rawItems = Array.isArray(opts.items) ? opts.items : [];
    const items = rawItems.filter(
      (it) => it && it.id && Array.isArray(it.accepted_utterances) && it.accepted_utterances.length > 0
    );
    if (items.length === 0) {
      throw new Error("createSteppingStonesEngine requires a non-empty items array");
    }
    const voiceMatcher = opts.voiceMatcher;
    if (!voiceMatcher || typeof voiceMatcher.createCurriculumMatcher !== "function") {
      throw new Error("createSteppingStonesEngine requires voiceMatcher.createCurriculumMatcher");
    }

    const tierNum = Number(opts.tier || 1);
    const config = TIER_CONFIG[tierNum] || TIER_CONFIG[1];
    const rng =
      typeof opts.rng === "function"
        ? opts.rng
        : opts.seed !== undefined && opts.seed !== null
          ? createSeededRng(opts.seed)
          : Math.random;

    const matcher = voiceMatcher.createCurriculumMatcher(items);

    let status = "idle";
    let trail = [];
    let currentRowIndex = 0;
    let stars = 0;
    let splashCount = 0;
    let sinkCount = 0;
    let streak = 0;
    let bestStreak = 0;
    let fireflies = 0;
    let padPhase = "steady";
    let padElapsedMs = 0;
    let lastTickMs = 0;
    let safetyLogActive = false;
    let dryFeetCrossing = false;
    let totalHints = 0;
    let unrecognizedCount = 0;
    let micGated = false;
    let lastActivityMs = 0;
    let pathHistory = [];
    const sessionRecentClueKeys = new Set();

    function buildTrail() {
      // Partition items into coherent semantic category buckets (number / shape / color / other)
      const bucketsByCategory = new Map();
      for (const it of items) {
        const cat = classifyStoneCategory(it);
        if (!bucketsByCategory.has(cat)) bucketsByCategory.set(cat, []);
        bucketsByCategory.get(cat).push(it);
      }

      function canFillRow(bucketItems) {
        const picked = [];
        for (const cand of bucketItems) {
          if (picked.every((ex) => !isConfusablePair(cand, ex))) {
            picked.push(cand);
            if (picked.length >= config.stonesPerRow) return true;
          }
        }
        return false;
      }

      const fullBuckets = [];
      for (const [cat, list] of bucketsByCategory.entries()) {
        if (canFillRow(list)) {
          fullBuckets.push({
            category: cat,
            items: list,
            deck: shuffleArray(list, rng),
            pos: 0,
          });
        }
      }

      const bucketOrder = shuffleArray(fullBuckets, rng);
      let fallbackDeck = shuffleArray(items, rng);
      let fallbackPos = 0;

      function nextPoolFromBucket(bucket) {
        if (bucket.pos >= bucket.deck.length) {
          bucket.deck = shuffleArray(bucket.items, rng);
          bucket.pos = 0;
        }
        const ordered = bucket.deck.slice(bucket.pos).concat(bucket.deck.slice(0, bucket.pos));
        bucket.pos = (bucket.pos + 1) % bucket.deck.length;
        return ordered;
      }

      function nextFallbackPool() {
        if (fallbackPos >= fallbackDeck.length) {
          fallbackDeck = shuffleArray(items, rng);
          fallbackPos = 0;
        }
        const ordered = fallbackDeck.slice(fallbackPos).concat(fallbackDeck.slice(0, fallbackPos));
        fallbackPos = (fallbackPos + 1) % fallbackDeck.length;
        return ordered;
      }

      const roundRecentClueKeys = new Set(sessionRecentClueKeys);
      const built = [];

      for (let rowIndex = 0; rowIndex < config.rows; rowIndex++) {
        const chosenItems = [];
        const activeBucket =
          bucketOrder.length > 0 ? bucketOrder[rowIndex % bucketOrder.length] : null;
        const pool = activeBucket ? nextPoolFromBucket(activeBucket) : nextFallbackPool();

        for (let slot = 0; slot < config.stonesPerRow; slot++) {
          let picked = null;
          let candidateOrder = pool;

          // On Tiers 3-4 for numeric rows, prefer closer numeric distractors around the anchor stone
          if (
            activeBucket &&
            activeBucket.category === "number" &&
            config.tier >= 3 &&
            chosenItems.length > 0
          ) {
            const anchorNum = extractCanonicalNumber(chosenItems[0]);
            if (anchorNum !== null) {
              candidateOrder = pool.slice().sort((a, b) => {
                const na = extractCanonicalNumber(a);
                const nb = extractCanonicalNumber(b);
                const da = na === null ? 999 : Math.abs(na - anchorNum);
                const db = nb === null ? 999 : Math.abs(nb - anchorNum);
                if (da !== db) return da - db;
                return rng() - 0.5;
              });
            }
          }

          for (const candidate of candidateOrder) {
            if (chosenItems.every((existing) => !isConfusablePair(candidate, existing))) {
              picked = candidate;
              break;
            }
          }
          if (picked) {
            chosenItems.push(picked);
          } else if (chosenItems.length === 0 && pool.length > 0) {
            chosenItems.push(pool[0]);
          }
        }

        const shuffledItems = shuffleArray(chosenItems, rng);
        const draftStones = shuffledItems.map((item, stoneIndex) => ({
          uid: "stone-" + rowIndex + "-" + stoneIndex,
          rowIndex,
          stoneIndex,
          itemId: item.id,
          item,
        }));

        const rule = buildRowRule(draftStones, {
          tier: config.tier,
          rng,
          sessionItems: items,
          recentClueKeys: roundRecentClueKeys,
        });

        if (rule && rule.promptKey) {
          const pairKey = rule.targetItemId + "::" + rule.promptKey;
          roundRecentClueKeys.add(pairKey);
          roundRecentClueKeys.add(rule.promptKey);
          sessionRecentClueKeys.add(pairKey);
          if (sessionRecentClueKeys.size > 48) {
            const oldest = sessionRecentClueKeys.values().next().value;
            sessionRecentClueKeys.delete(oldest);
          }
        }

        const stones = draftStones.map((entry) => {
          const isTarget = entry.itemId === rule.targetItemId;
          return {
            uid: entry.uid,
            rowIndex: entry.rowIndex,
            stoneIndex: entry.stoneIndex,
            itemId: entry.itemId,
            item: entry.item,
            isTarget,
            kind: isTarget ? "correct" : "wrong",
            hinted: false,
            splashed: false,
            stepped: false,
          };
        });

        built.push({
          rowIndex,
          stones,
          targetItemId: rule.targetItemId,
          rule,
          completed: false,
        });
      }
      return built;
    }

    function getCurrentRow() {
      return status === "playing" && trail[currentRowIndex] ? trail[currentRowIndex] : null;
    }

    function getCurrentRule() {
      const row = getCurrentRow();
      return row ? row.rule : null;
    }

    function getState() {
      return {
        status,
        tier: config.tier,
        totalRows: trail.length,
        currentRowIndex,
        stars,
        splashCount,
        sinkCount,
        streak,
        bestStreak,
        fireflies,
        padPhase,
        padElapsedMs,
        safetyLogActive,
        dryFeetCrossing,
        totalHints,
        unrecognizedCount,
        micGated,
        currentRow: getCurrentRow(),
        currentRule: getCurrentRule(),
        trail: trail.slice(),
        pathHistory: pathHistory.slice(),
      };
    }

    function start(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      status = "playing";
      currentRowIndex = 0;
      stars = 0;
      splashCount = 0;
      sinkCount = 0;
      streak = 0;
      bestStreak = 0;
      fireflies = 0;
      padPhase = "steady";
      padElapsedMs = 0;
      lastTickMs = t;
      safetyLogActive = false;
      dryFeetCrossing = false;
      totalHints = 0;
      unrecognizedCount = 0;
      micGated = false;
      pathHistory = [];
      lastActivityMs = t;
      trail = buildTrail();
      return getState();
    }

    function stop() {
      status = "stopped";
      micGated = false;
      return getState();
    }

    function pickHintStone(row) {
      if (!row || !Array.isArray(row.stones) || row.stones.length === 0) return null;
      return row.stones.find((s) => s.isTarget) || row.stones[0];
    }

    function resetRowStoneFlags(targetRow) {
      if (!targetRow || !Array.isArray(targetRow.stones)) return;
      targetRow.completed = false;
      for (const s of targetRow.stones) {
        s.stepped = false;
        s.splashed = false;
        s.hinted = false;
      }
    }

    function tick(nowMs, tickOpts) {
      if (status !== "playing") return [];
      const row = trail[currentRowIndex];
      if (!row) return [];
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      const dt = Math.max(0, t - lastTickMs);
      const externalPaused = Boolean(tickOpts && (tickOpts.paused || tickOpts.micGated));

      if (micGated || externalPaused) {
        lastTickMs = t;
        if (externalPaused && dt > 0) {
          lastActivityMs += dt;
        }
        return [];
      }

      lastTickMs = t;

      // On Row 0 (solid grassy near bank), preserve gentle idle-hint timing without sinking.
      if (currentRowIndex === 0) {
        padPhase = "steady";
        if (t - lastActivityMs >= config.idleHintMs) {
          const hintStone = pickHintStone(row);
          if (!hintStone) return [];
          hintStone.hinted = true;
          micGated = true;
          totalHints += 1;
          lastActivityMs = t;
          return [
            {
              type: "hint",
              trigger: "idle",
              rowIndex: currentRowIndex,
              stone: hintStone,
              audioSequence: ["prompt:hint_try_saying", "item:" + hintStone.itemId],
            },
          ];
        }
        return [];
      }

      // On river lily pads (currentRowIndex >= 1), run steady -> wobble -> sink timer.
      padElapsedMs += dt;

      if (padElapsedMs >= config.padSinkMs) {
        sinkCount += 1;
        streak = 0;
        unrecognizedCount = 0;
        padElapsedMs = 0;
        padPhase = "steady";
        lastActivityMs = t;

        if (config.tier === 1) {
          safetyLogActive = true;
          const hintStone = pickHintStone(row);
          if (hintStone) {
            hintStone.hinted = true;
            micGated = true;
            totalHints += 1;
          }
          return [
            {
              type: "pad_sink",
              consequence: "safety_log",
              rowIndex: currentRowIndex,
              nextRowIndex: currentRowIndex,
              sfx: "river_splash",
              stone: hintStone,
              audioSequence: hintStone
                ? ["prompt:hint_try_saying", "item:" + hintStone.itemId]
                : [],
            },
          ];
        }

        const fromRowIndex = currentRowIndex;
        for (const s of row.stones) {
          s.splashed = false;
          s.hinted = false;
        }
        currentRowIndex = Math.max(0, currentRowIndex - 1);
        stars = Math.max(0, stars - 1);
        safetyLogActive = false;
        while (pathHistory.length > currentRowIndex) {
          pathHistory.pop();
        }
        const targetRow = trail[currentRowIndex];
        resetRowStoneFlags(targetRow);
        const clueSeq =
          targetRow && targetRow.rule && Array.isArray(targetRow.rule.audioSequence)
            ? targetRow.rule.audioSequence
            : [];
        return [
          {
            type: "pad_sink",
            consequence: "step_back",
            fromRowIndex,
            rowIndex: currentRowIndex,
            nextRowIndex: currentRowIndex,
            sfx: "river_splash",
            rule: targetRow ? targetRow.rule : null,
            audioSequence: ["prompt:try_again_gentle"].concat(clueSeq),
          },
        ];
      }

      if (padPhase === "steady" && padElapsedMs >= config.padWobbleMs) {
        padPhase = "wobble";
        return [
          {
            type: "pad_wobble",
            rowIndex: currentRowIndex,
            padPhase: "wobble",
            sfx: "pad_wobble",
          },
        ];
      }

      return [];
    }

    function handleUtterance(rawText, callOpts) {
      if (status !== "playing") {
        return { action: "ignored_not_playing", status };
      }
      if (micGated) {
        return { action: "ignored_mic_gated" };
      }

      const cOpts = callOpts || {};
      const t = typeof cOpts.nowMs === "number" ? cOpts.nowMs : Date.now();
      const row = trail[currentRowIndex];
      const activeIds = row ? row.stones.map((s) => s.itemId) : [];

      const matchOpts = {};
      if (cOpts.confidence !== undefined) matchOpts.confidence = cOpts.confidence;
      if (cOpts.minConfidence !== undefined) matchOpts.minConfidence = cOpts.minConfidence;
      const match = matcher.matchActiveMoles(rawText, activeIds, matchOpts);

      if (match && match.command === "stop") {
        status = "stopped";
        return { action: "command", command: "stop", match };
      }
      if (match && match.command === "repeat") {
        lastActivityMs = t;
        lastTickMs = t;
        const rule = row ? row.rule : null;
        return {
          action: "command",
          command: "repeat",
          rule,
          audioSequence: rule && Array.isArray(rule.audioSequence) ? rule.audioSequence.slice() : [],
          match,
        };
      }

      if (match && match.matched && match.matchedId && row) {
        const stone = row.stones.find((s) => s.itemId === match.matchedId);
        if (stone) {
          if (!stone.isTarget) {
            stone.splashed = true;
            splashCount += 1;
            streak = 0;
            unrecognizedCount = 0;
            lastActivityMs = t;
            lastTickMs = t;
            if (currentRowIndex >= 1 && config.padSplashPenaltyMs > 0) {
              padElapsedMs = Math.min(
                Math.max(0, config.padSinkMs - 1),
                padElapsedMs + config.padSplashPenaltyMs
              );
              if (padPhase === "steady" && padElapsedMs >= config.padWobbleMs) {
                padPhase = "wobble";
              }
            }
            const clueSeq = row.rule && Array.isArray(row.rule.audioSequence) ? row.rule.audioSequence : [];
            return {
              action: "splash",
              sfx: "river_splash",
              rowIndex: currentRowIndex,
              stone,
              splashCount,
              streak,
              padPhase,
              rule: row.rule,
              audioSequence: ["prompt:try_again_gentle"].concat(clueSeq),
              match,
            };
          }

          const wasSteady = padPhase === "steady" && !safetyLogActive;
          if (wasSteady) {
            streak += 1;
            fireflies += 1;
            if (streak > bestStreak) bestStreak = streak;
          } else {
            streak = 0;
          }

          stone.stepped = true;
          row.completed = true;
          const starsAwarded = 1;
          stars += starsAwarded;
          unrecognizedCount = 0;
          padPhase = "steady";
          padElapsedMs = 0;
          safetyLogActive = false;
          lastActivityMs = t;
          lastTickMs = t;

          const prevRowIndex = currentRowIndex;
          currentRowIndex += 1;
          pathHistory.push({
            rowIndex: prevRowIndex,
            stoneIndex: stone.stoneIndex,
            itemId: stone.itemId,
            ruleId: row.rule ? row.rule.ruleId : "",
            starsAwarded,
            quickHop: wasSteady,
          });

          const roundComplete = currentRowIndex >= trail.length;
          if (roundComplete) {
            status = "round_complete";
            dryFeetCrossing = splashCount === 0 && sinkCount === 0;
          }
          const nextRow = !roundComplete && trail[currentRowIndex] ? trail[currentRowIndex] : null;

          return {
            action: "step",
            sfx: "river_hop",
            bonusSfx: wasSteady && streak >= 2 ? "firefly_chime" : null,
            winSfx: roundComplete ? "river_cheer" : null,
            roundComplete,
            dryFeetCrossing,
            quickHop: wasSteady,
            streak,
            bestStreak,
            fireflies,
            starsAwarded,
            stars,
            rowIndex: prevRowIndex,
            nextRowIndex: currentRowIndex,
            nextRule: nextRow ? nextRow.rule : null,
            stone,
            match,
          };
        }
      }

      if (match && match.reason !== "empty") {
        unrecognizedCount += 1;
        lastActivityMs = t;
        lastTickMs = t;
        if (unrecognizedCount >= config.maxRetriesBeforeHint) {
          unrecognizedCount = 0;
          const hintStone = pickHintStone(row);
          if (hintStone) {
            hintStone.hinted = true;
            micGated = true;
            totalHints += 1;
            return {
              action: "hint",
              trigger: "retries",
              rowIndex: currentRowIndex,
              stone: hintStone,
              audioSequence: ["prompt:hint_try_saying", "item:" + hintStone.itemId],
              match,
            };
          }
        }
        return {
          action: "retry",
          unrecognizedCount,
          retriesRemaining: config.maxRetriesBeforeHint - unrecognizedCount,
          match,
        };
      }

      return { action: "ignored", match };
    }

    function finishHintPlayback(nowMs) {
      const t = typeof nowMs === "number" ? nowMs : Date.now();
      micGated = false;
      padPhase = "steady";
      padElapsedMs = 0;
      lastActivityMs = t;
      lastTickMs = t;
      return getState();
    }

    function getGrammar() {
      return matcher.buildConstrainedGrammar(
        items.map((it) => it.id),
        { includeCommands: true }
      );
    }

    return {
      start,
      stop,
      tick,
      handleUtterance,
      finishHintPlayback,
      getGrammar,
      getCurrentRow,
      getCurrentRule,
      getState,
    };
  }

  return {
    SUPPORTED_DOMAINS,
    TIER_CONFIG,
    SHAPE_ATTRIBUTE_RULES,
    SHAPE_CLUE_VARIANTS,
    COLOR_ASSOCIATION_RULES,
    COLOR_CLUE_VARIANTS,
    NUMBER_FACT_CLUES,
    createSeededRng,
    getCanonicalConceptKey,
    classifyStoneCategory,
    normalizeUtteranceSet,
    isConfusablePair,
    normalizeDomainKey,
    filterItemsForSession,
    buildRowRule,
    createSteppingStonesEngine,
  };
});
