
/**
 * These are "pre-generated" thematic backgrounds for the novels.
 * Keys map either to the book's own S3 fallback asset under
 * backgrounds/fallbacks/<book-id>/ or, when none exists yet,
 * to that book's own cover image (never cross-book URLs).
 *
 * CHAPTER DEFAULTS:
 * You can specify chapter-specific fallbacks by adding a key like "ch1_default"
 * where 1 is the 1-indexed chapter number.
 */

export const NOVEL_THEMES: Record<string, Record<string, string>> = {
  '1984': {
    apartment_interior: "/images/covers/1984.jpg",
    telescreen_wall: "/images/covers/1984.jpg",
    victory_mansions: "/images/covers/1984.jpg",
    ministry_of_truth: "/images/covers/1984.jpg",
    london_ruins: "/images/covers/1984.jpg",
    canteen: "/images/covers/1984.jpg",
    charrington_shop: "/images/covers/1984.jpg",
    golden_country: "/images/covers/1984.jpg",
    room_101: "/images/covers/1984.jpg",
    chestnut_tree_cafe: "/images/covers/1984.jpg",
    default: "/images/covers/1984.jpg"
  },
  'great-gatsby': {
    nick_bungalow: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fnick_bungalow.jpg",
    west_egg_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fwest_egg_exterior.jpg",
    east_egg_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Feast_egg_exterior.jpg",
    gatsby_mansion_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fgatsby_mansion_interior.jpg",
    buchanan_mansion_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fbuchanan_mansion_interior.jpg",
    valley_of_ashes: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fvalley_of_ashes.jpg",
    wilson_garage_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fwilson_garage_exterior.jpg",
    myrtle_apartment: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fmyrtle_apartment.jpg",
    plaza_hotel_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fplaza_hotel_interior.jpg",
    gatsby_library: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fgatsby_library.jpg",
    long_island_sound: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Flong_island_sound.jpg",
    gatsby_pool: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fgatsby_pool.jpg",
    cemetery: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fcemetery.jpg",
    new_york_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fnew_york_street.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-gatsby%2Fdefault.jpg"
  },
  'pride-prejudice': {
    longbourn_estate: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Flongbourn_estate.jpg",
    longbourn_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Flongbourn_interior.jpg",
    netherfield_park: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Fnetherfield_park.jpg",
    pemberley_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Fpemberley_exterior.jpg",
    meryton_village: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Fmeryton_village.jpg",
    ballroom_scene: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Fballroom_scene.jpg",
    hunsford_parsonage: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Fhunsford_parsonage.jpg",
    rosings_park: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Frosings_park.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpride-prejudice%2Fdefault.jpg"
  },
  'the-trial': {
    arrest_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Farrest_room.jpg",
    courtroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Fcourtroom.jpg",
    bureaucratic_office: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Fbureaucratic_office.jpg",
    cathedral: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Fcathedral.jpg",
    alleyway: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Falleyway.jpg",
    boarding_house: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Fdefault.jpg",
    bank_office: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Fdefault.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-trial%2Fdefault.jpg"
  },
  'aesop-fables': {
    river_bank: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Friver_bank.jpg",
    bridge_over_water: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Fbridge_over_water.jpg",
    forest_clearing: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Fforest_clearing.jpg",
    vineyard_sunny: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Fvineyard_sunny.jpg",
    summer_field: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Fsummer_field.jpg",
    winding_road: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Fwinding_road.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Faesop-fables%2Fdefault.jpg"
  },
  'animal-farm': {
    barn: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fbarn.jpg",
    farm_yard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Ffarm_yard.jpg",
    hayfield: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fhayfield.jpg",
    battlefield: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fbattlefield.jpg",
    dogs_chase: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fdogs_chase.jpg",
    farmhouse: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Ffarmhouse.jpg",
    manor_house: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fmanor_house.jpg",
    manor_farm: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fmanor_farm.jpg",
    orchard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Forchard.jpg",
    pasture: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fpasture.jpg",
    barn_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fbarn_interior.jpg",
    windmill: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fwindmill.jpg",
    windmill_ruins: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fwindmill_ruins.jpg",
    executions: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fexecutions.jpg",
    explosion_windmill: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fexplosion_windmill.jpg",
    knacker_van: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fknacker_van.jpg",
    pigs_humans: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fpigs_humans.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fanimal-farm%2Fmanor_farm.jpg"
  },
  'alice-wonderland': {
    riverbank: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Friverbank.jpg",
    rabbit_hole: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Frabbit_hole.jpg",
    hall_of_doors: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Fhall_of_doors.jpg",
    pool_of_tears: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Fpool_of_tears.jpg",
    tea_party: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Ftea_party.jpg",
    garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Fgarden.jpg",
    courtroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Fcourtroom.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Falice-wonderland%2Fdefault.jpg"
  },
  'romeo-juliet': {
    verona_square: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fverona_square.jpg",
    verona_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fverona_street.jpg",
    verona_street_dusk: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fverona_street_dusk.jpg",
    capulet_house_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fcapulet_house_interior.jpg",
    capulet_ball: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fcapulet_ball.jpg",
    capulet_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fcapulet_garden.jpg",
    friar_cell: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Ffriar_cell.jpg",
    juliet_chamber: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fjuliet_chamber.jpg",
    mantua_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fmantua_street.jpg",
    capulet_tomb: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fcapulet_tomb.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fromeo-juliet%2Fdefault.jpg"
  },
  'crime-punishment': {
    st_petersburg_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fst_petersburg_street.jpg",
    raskolnikov_garret: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fraskolnikov_garret.jpg",
    pawnbroker_apartment: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fpawnbroker_apartment.jpg",
    tavern: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Ftavern.jpg",
    neva_river: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fneva_river.jpg",
    sonia_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fsonia_room.jpg",
    police_station: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fpolice_station.jpg",
    siberian_exile: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fsiberian_exile.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fcrime-punishment%2Fdefault.jpg"
  },
  'war-and-peace': {
    petersburg_salon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fpetersburg_salon.jpg",
    petersburg_salon_crowded: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fpetersburg_salon_crowded.jpg",
    petersburg_salon_exit: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fpetersburg_salon_exit.jpg",
    petersburg_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fpetersburg_study.jpg",
    petersburg_night: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fpetersburg_night.jpg",
    petersburg_night_window: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fpetersburg_night_window.jpg",
    moscow_house: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fmoscow_house.jpg",
    conservatory: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fconservatory.jpg",
    austerlitz_field: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fausterlitz_field.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwar-and-peace%2Fdefault.jpg"
  },
  'genesis': {
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgenesis%2Feden_garden.jpg",
    eden_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgenesis%2Feden_garden.jpg",
    tower_of_babel: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgenesis%2Ftower_of_babel.jpg",
    noah_ark: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgenesis%2Fnoah_ark.jpg"
  },
  'the-sun-also-rises': {
    paris_cafe: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-sun-also-rises%2Fparis_cafe.jpg",
    pamplona_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-sun-also-rises%2Fpamplona_street.jpg",
    bullring: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-sun-also-rises%2Fbullring.jpg",
    fishing_river: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-sun-also-rises%2Ffishing_river.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-sun-also-rises%2Fparis_cafe.jpg"
  },
  'the-republic': {
    athens_courtyard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg",
    athens_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg",
    piraeus_harbor: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fpiraeus_harbor.jpg",
    harbor: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fpiraeus_harbor.jpg",
    ideal_city: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg",
    the_cave: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fthe_cave.jpg",
    cosmic_landscape: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg",
    inside_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg",
    outside: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-republic%2Fdefault.jpg"
  },
  'bhagavad-gita': {
    battlefield_dawn: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fbhagavad-gita%2Fbattlefield_dawn.jpg",
    divine_chariot: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fbhagavad-gita%2Fdivine_chariot.jpg",
    divine_revelation: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fbhagavad-gita%2Fdivine_revelation.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fbhagavad-gita%2Fbattlefield_dawn.jpg"
  },
  'das-kapital': {
    victorian_market: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdas-kapital%2Fvictorian_market.jpg",
    industrial_london: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdas-kapital%2Findustrial_london.jpg",
    victorian_factory: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdas-kapital%2Fvictorian_factory.jpg",
    industrial_landscape: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdas-kapital%2Findustrial_landscape.jpg",
    factory_sunset: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdas-kapital%2Ffactory_sunset.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdas-kapital%2Fdefault.jpg"
  },
  'huckleberry-finn': {
    river_cabin: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Friver_cabin.jpg",
    jacksons_island: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Fjacksons_island.jpg",
    mississippi_river: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Fmississippi_river.jpg",
    mississippi_river_night: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Fmississippi_river_night.jpg",
    river_night: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Friver_night.jpg",
    river_fog: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Friver_fog.jpg",
    river_sunset: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Friver_sunset.jpg",
    phelps_farm: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Fphelps_farm.jpg",
    victorian_parlor: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Fvictorian_parlor.jpg",
    river_cave: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Friver_cave.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhuckleberry-finn%2Fdefault.jpg"
  },
  'hamlet': {
    castle_ramparts: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fcastle_ramparts.jpg",
    castle_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fcastle_hall.jpg",
    castle_gallery: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fcastle_gallery.jpg",
    throne_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fthrone_room.jpg",
    queens_closet: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fqueens_closet.jpg",
    graveyard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fgraveyard.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhamlet%2Fcastle_ramparts.jpg"
  },
  'gilgamesh': {
    uruk_city: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgilgamesh%2Furuk_city.jpg",
    cedar_forest: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgilgamesh%2Fcedar_forest.jpg",
    underworld: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgilgamesh%2Funderworld.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgilgamesh%2Fdefault.jpg"
  },
  'moby-dick': {
    pequod_deck: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmoby-dick%2Fpequod_deck.jpg",
    whaling_town: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmoby-dick%2Fwhaling_town.jpg",
    open_ocean: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmoby-dick%2Fopen_ocean.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmoby-dick%2Fpequod_deck.jpg"
  },
  'the-odyssey': {
    ithaca_coast: "/images/covers/the-odyssey.jpg",
    ithaca_palace: "/images/covers/the-odyssey.jpg",
    aegean_sea: "/images/covers/the-odyssey.jpg",
    mount_olympus: "/images/covers/the-odyssey.jpg",
    ogygia_island: "/images/covers/the-odyssey.jpg",
    cyclops_cave: "/images/covers/the-odyssey.jpg",
    aeaea_island: "/images/covers/the-odyssey.jpg",
    underworld: "/images/covers/the-odyssey.jpg",
    phaeacia: "/images/covers/the-odyssey.jpg",
    sparta_palace: "/images/covers/the-odyssey.jpg",
    swineherd_hut: "/images/covers/the-odyssey.jpg",
    default: "/images/covers/the-odyssey.jpg"
  },
  'the-brothers-karamazov': {
    russian_estate: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Frussian_estate.jpg",
    monastery_cell: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Fmonastery_cell.jpg",
    tavern_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Ftavern_interior.jpg",
    karamazov_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Fkaramazov_garden.jpg",
    courtroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Fcourtroom.jpg",
    petersburg_salon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Fpetersburg_salon.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-brothers-karamazov%2Fdefault.jpg"
  },
  'great-expectations': {
    london_marsh: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Flondon_marsh.jpg",
    satis_house_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Fsatis_house_exterior.jpg",
    miss_havisham_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Fmiss_havisham_room.jpg",
    pip_london_lodgings: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Fpip_london_lodgings.jpg",
    smith_house: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Fsmith_house.jpg",
    london_river_thames: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Flondon_river_thames.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgreat-expectations%2Fdefault.jpg"
  },
  'emma': {
    hartfield_estate: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhartfield_estate.jpg",
    hartfield_drawing_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhartfield_drawing_room.jpg",
    hartfield_bedroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhartfield_bedroom.jpg",
    highbury_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhighbury_street.jpg",
    hartfield_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhartfield_hall.jpg",
    victorian_parlor: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fvictorian_parlor.jpg",
    donwell_abbey_gardens: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fdonwell_abbey_gardens.jpg",
    box_hill: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fbox_hill.jpg",
    hartfield_gardens: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhartfield_gardens.jpg",
    victorian_church_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fvictorian_church_interior.jpg",
    victorian_ballroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fvictorian_ballroom.jpg",
    highbury_common: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fhighbury_common.jpg",
    carriage_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fcarriage_interior.jpg",
    poverty_cottage: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fpoverty_cottage.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Femma%2Fdefault.jpg"
  },
  'king-lear': {
    castle_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fking-lear%2Fcastle_hall.jpg",
    heath_storm: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fking-lear%2Fheath_storm.jpg",
    french_camp: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fking-lear%2Ffrench_camp.jpg",
    dover_cliffs: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fking-lear%2Fdover_cliffs.jpg",
    gloucester_castle: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fking-lear%2Fgloucester_castle.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fking-lear%2Fheath_storm.jpg"
  },
  'laches': {
    palaestra: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flaches%2Fpalaestra.jpg&v=1778922820844",
    athens_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flaches%2Fathens_street.jpg&v=1778922820844",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flaches%2Fdefault.jpg&v=1778922820844"
  },
  'nicomachean-ethics': {
    lyceum: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnicomachean-ethics%2Flyceum.jpg&v=1778922992775",
    athenian_agora: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnicomachean-ethics%2Fathenian_agora.jpg&v=1778922992775",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnicomachean-ethics%2Fdefault.jpg&v=1778922992775"
  },
  'origin-of-species': {
    hms_beagle: "/api/s3/get?key=backgrounds%2Ffallbacks%2Forigin-of-species%2Fhms_beagle.jpg&v=1778922920376",
    english_countryside: "/api/s3/get?key=backgrounds%2Ffallbacks%2Forigin-of-species%2Fenglish_countryside.jpg&v=1778922920376",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Forigin-of-species%2Fdefault.jpg&v=1778922920376"
  },
  'grimms-fairy-tales': {
    gingerbread_house: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgrimms-fairy-tales%2Fgingerbread_house.jpg&v=1778922241223",
    dark_forest: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgrimms-fairy-tales%2Fdark_forest.jpg&v=1778922241224",
    castle_tower: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgrimms-fairy-tales%2Fcastle_tower.jpg&v=1778922241224",
    village_square: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgrimms-fairy-tales%2Fvillage_square.jpg&v=1778922241224",
    witch_hut: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgrimms-fairy-tales%2Fwitch_hut.jpg&v=1778922241224",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgrimms-fairy-tales%2Fdefault.jpg&v=1778922241224"
  },
  'the-dead': {
    victorian_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-dead%2Fvictorian_study.jpg",
    victorian_bedroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-dead%2Fvictorian_bedroom.jpg",
    bedroom_dimly_lit: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-dead%2Fbedroom_dimly_lit.jpg",
    gresham_hotel: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-dead%2Fgresham_hotel.jpg",
    snowy_city: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-dead%2Fsnowy_city.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-dead%2Fdefault.jpg"
  },
  'jane-eyre': {
    victorian_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fvictorian_study.jpg&v=1778973820716",
    church: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fchurch.jpg&v=1778973820716",
    moors: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fmoors.jpg&v=1778973820716",
    bedroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fbedroom.jpg&v=1778973820716",
    dark_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fdark_room.jpg&v=1778973820716",
    mansion_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fmansion_exterior.jpg&v=1778973820716",
    garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fgarden.jpg&v=1778973820716",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjane-eyre%2Fdefault.jpg&v=1778973820716"
  },
  'gullivers-travels': {
    maritime: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgullivers-travels%2Fmaritime.jpg&v=1778974819130",
    island: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgullivers-travels%2Fisland.jpg&v=1778974819130",
    palace: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgullivers-travels%2Fpalace.jpg&v=1778974819130",
    village: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgullivers-travels%2Fvillage.jpg&v=1778974819130",
    ship_deck: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgullivers-travels%2Fship_deck.jpg&v=1778974819130",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fgullivers-travels%2Fdefault.jpg&v=1778974819130"
  },
  'sense-and-sensibility': {
    mansion_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fmansion_exterior.jpg",
    victorian_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fvictorian_study.jpg",
    garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fgarden.jpg",
    church: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fchurch.jpg",
    moors: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fmoors.jpg",
    bedroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fbedroom.jpg",
    dark_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fdark_room.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsense-and-sensibility%2Fdefault.jpg"
  },
  'meditations': {
    library: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmeditations%2Flibrary.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmeditations%2Fdefault.jpg"
  },
  'wuthering-heights': {
    moors: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fmoors.jpg",
    mansion_exterior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fmansion_exterior.jpg",
    dark_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fdark_room.jpg",
    victorian_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fvictorian_study.jpg",
    bedroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fbedroom.jpg",
    garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fgarden.jpg",
    church: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fchurch.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fwuthering-heights%2Fmoors.jpg"
  },
  'hadji-murad': {
    nature_field: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Fnature_field.jpg&v=1779307574310",
    caucasian_village: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Fcaucasian_village.jpg&v=1779307574310",
    russian_salon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Frussian_salon.jpg&v=1779307574310",
    military_tent: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Fmilitary_tent.jpg&v=1779307574310",
    palace_interior: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Fpalace_interior.jpg&v=1779307574310",
    nature_storm: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Fnature_storm.jpg&v=1779307574310",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhadji-murad%2Fdefault.jpg&v=1779307574310"
  },
  'lost-time': {
    combray_bedroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fcombray_bedroom.jpg&v=1779307673894",
    combray_street: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fcombray_street.jpg&v=1779307673894",
    swann_park: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fswann_park.jpg&v=1779307673894",
    verdurin_salon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fverdurin_salon.jpg&v=1779307673894",
    grand_hotel_balbec: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fgrand_hotel_balbec.jpg&v=1779307673894",
    nature_riverbank: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fnature_riverbank.jpg&v=1779307673894",
    champs_elysees: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fchamps_elysees.jpg&v=1779307673894",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Flost-time%2Fdefault.jpg&v=1779307673894"
  },
  'the-idiot': {
    epanchin_drawing_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-idiot%2Fepanchin_drawing_room.jpg&v=1779307774000",
    nastasya_parlor: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-idiot%2Fnastasya_parlor.jpg&v=1779307774000",
    rogozhin_gloom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-idiot%2Frogozhin_gloom.jpg&v=1779307774000",
    pavlovsk_veranda: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-idiot%2Fpavlovsk_veranda.jpg&v=1779307774000",
    swiss_mountains: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-idiot%2Fswiss_mountains.jpg&v=1779307774000",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-idiot%2Fdefault.jpg&v=1779307774000"
  },
  'the-magic-mountain': {
    sanatorium_balcony: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-magic-mountain%2Fsanatorium_balcony.jpg&v=1779307874000",
    snow_landscape: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-magic-mountain%2Fsnow_landscape.jpg&v=1779307874000",
    dining_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-magic-mountain%2Fdining_hall.jpg&v=1779307874000",
    lecture_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-magic-mountain%2Flecture_hall.jpg&v=1779307874000",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-magic-mountain%2Fdefault.jpg&v=1779307874000"
  },
  'the-screwtape-letters': {
    infernal_office: "/images/covers/the-screwtape-letters.jpg",
    parish_church: "/images/covers/the-screwtape-letters.jpg",
    english_parlor: "/images/covers/the-screwtape-letters.jpg",
    dark_study: "/images/covers/the-screwtape-letters.jpg",
    dining_party: "/images/covers/the-screwtape-letters.jpg",
    country_garden: "/images/covers/the-screwtape-letters.jpg",
    wartime_blitz: "/images/covers/the-screwtape-letters.jpg",
    heavenly_threshold: "/images/covers/the-screwtape-letters.jpg",
    default: "/images/covers/the-screwtape-letters.jpg"
  },
  'candide': {
    westphalia_castle: "/images/covers/candide.jpg",
    battlefield: "/images/covers/candide.jpg",
    lisbon_harbor: "/images/covers/candide.jpg",
    port_harbor: "/images/covers/candide.jpg",
    jungle_river: "/images/covers/candide.jpg",
    eldorado_palace: "/images/covers/candide.jpg",
    venice_carnival: "/images/covers/candide.jpg",
    constantinople_garden: "/images/covers/candide.jpg",
    default: "/images/covers/candide.jpg"
  },
  'parable-of-the-sower': {
    robledo_cul_de_sac: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Frobledo_cul_de_sac.jpg",
    olamina_home: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Folamina_home.jpg",
    robledo_in_flames: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Frobledo_in_flames.jpg",
    highway_101: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Fhighway_101.jpg",
    coastal_camp: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Fcoastal_camp.jpg",
    acorn_community: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Facorn_community.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fparable-of-the-sower%2Fdefault.jpg"
  },
  'the-castle': {
    snowy_village: "/images/covers/the-castle.jpg",
    bridge_inn: "/images/covers/the-castle.jpg",
    gentlemens_inn: "/images/covers/the-castle.jpg",
    bureaucratic_archive: "/images/covers/the-castle.jpg",
    schoolhouse: "/images/covers/the-castle.jpg",
    barnabas_cottage: "/images/covers/the-castle.jpg",
    castle_corridor: "/images/covers/the-castle.jpg",
    default: "/images/covers/the-castle.jpg"
  },
  'ecclesiastes': {
    jerusalem_palace: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Fjerusalem_palace.jpg",
    royal_gardens: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Froyal_gardens.jpg",
    sunlit_wilderness: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Fsunlit_wilderness.jpg",
    temple_courtyard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Ftemple_courtyard.jpg",
    marketplace_city: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Fmarketplace_city.jpg",
    aging_house: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Ftemple_courtyard.jpg",
    scroll_chamber: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Fsunlit_wilderness.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fecclesiastes%2Fsunlit_wilderness.jpg"
  },
  'lord-of-the-rings': {
    shire_hobbiton: "/images/covers/lord-of-the-rings.jpg",
    bag_end: "/images/covers/lord-of-the-rings.jpg",
    shire_woods: "/images/covers/lord-of-the-rings.jpg",
    bree_prancing_pony: "/images/covers/lord-of-the-rings.jpg",
    weathertop: "/images/covers/lord-of-the-rings.jpg",
    rivendell: "/images/covers/lord-of-the-rings.jpg",
    misty_mountains: "/images/covers/lord-of-the-rings.jpg",
    mines_of_moria: "/images/covers/lord-of-the-rings.jpg",
    khazad_dum_bridge: "/images/covers/lord-of-the-rings.jpg",
    lothlorien: "/images/covers/lord-of-the-rings.jpg",
    anduin_river: "/images/covers/lord-of-the-rings.jpg",
    amon_hen: "/images/covers/lord-of-the-rings.jpg",
    rohan_plains: "/images/covers/lord-of-the-rings.jpg",
    edoras_meduseld: "/images/covers/lord-of-the-rings.jpg",
    fangorn_forest: "/images/covers/lord-of-the-rings.jpg",
    helms_deep: "/images/covers/lord-of-the-rings.jpg",
    isengard: "/images/covers/lord-of-the-rings.jpg",
    dead_marshes: "/images/covers/lord-of-the-rings.jpg",
    ithilien: "/images/covers/lord-of-the-rings.jpg",
    shelobs_lair: "/images/covers/lord-of-the-rings.jpg",
    minas_tirith: "/images/covers/lord-of-the-rings.jpg",
    pelennor_fields: "/images/covers/lord-of-the-rings.jpg",
    black_gate: "/images/covers/lord-of-the-rings.jpg",
    mount_doom: "/images/covers/lord-of-the-rings.jpg",
    grey_havens: "/images/covers/lord-of-the-rings.jpg",
    default: "/images/covers/lord-of-the-rings.jpg"
  },
  'a-confession': {
    yasnaya_study: "/images/covers/a-confession.jpg",
    petersburg_salon: "/images/covers/a-confession.jpg",
    night_window: "/images/covers/a-confession.jpg",
    moscow_house: "/images/covers/a-confession.jpg",
    russian_estate: "/images/covers/a-confession.jpg",
    monastery_cell: "/images/covers/a-confession.jpg",
    russian_countryside: "/images/covers/a-confession.jpg",
    dark_storm: "/images/covers/a-confession.jpg",
    orthodox_church: "/images/covers/a-confession.jpg",
    garret_despair: "/images/covers/a-confession.jpg",
    peasant_cottage: "/images/covers/a-confession.jpg",
    default: "/images/covers/a-confession.jpg"
  },
  'resurrection': {
    prison_cell: "/images/covers/resurrection.jpg",
    prison_office: "/images/covers/resurrection.jpg",
    courtroom: "/images/covers/resurrection.jpg",
    korchagin_salon: "/images/covers/resurrection.jpg",
    moscow_house: "/images/covers/resurrection.jpg",
    aunts_estate: "/images/covers/resurrection.jpg",
    easter_church: "/images/covers/resurrection.jpg",
    panovo_village: "/images/covers/resurrection.jpg",
    russian_field: "/images/covers/resurrection.jpg",
    petersburg_salon: "/images/covers/resurrection.jpg",
    senate_chamber: "/images/covers/resurrection.jpg",
    toporoff_study: "/images/covers/resurrection.jpg",
    siberian_road: "/images/covers/resurrection.jpg",
    siberian_storm: "/images/covers/resurrection.jpg",
    halting_station: "/images/covers/resurrection.jpg",
    snowy_road: "/images/covers/resurrection.jpg",
    default: "/images/covers/resurrection.jpg"
  },
  'what-is-art': {
    yasnaya_study: "/images/covers/what-is-art.jpg",
    opera_rehearsal: "/images/covers/what-is-art.jpg",
    petersburg_salon: "/images/covers/what-is-art.jpg",
    academy_hall: "/images/covers/what-is-art.jpg",
    peasant_village: "/images/covers/what-is-art.jpg",
    russian_field: "/images/covers/what-is-art.jpg",
    orthodox_church: "/images/covers/what-is-art.jpg",
    artisan_workshop: "/images/covers/what-is-art.jpg",
    default: "/images/covers/what-is-art.jpg"
  },
  'siddhartha': {
    brahmin_courtyard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fbrahmin_courtyard.jpg",
    samana_forest: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fsamana_forest.jpg",
    jetavana_grove: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fjetavana_grove.jpg",
    mountain_dawn: "/images/covers/siddhartha.jpg",
    kamala_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fkamala_garden.jpg",
    merchant_city: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fmerchant_city.jpg",
    river_ferry: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Friver_ferry.jpg",
    ferryman_hut: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fferryman_hut.jpg",
    sunlit_river: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Fsunlit_river.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fsiddhartha%2Friver_ferry.jpg"
  },
  'steppenwolf': {
    boarding_room: "/images/covers/steppenwolf.jpg",
    rainy_alley: "/images/covers/steppenwolf.jpg",
    harry_study: "/images/covers/steppenwolf.jpg",
    professor_parlor: "/images/covers/steppenwolf.jpg",
    black_eagle_tavern: "/images/covers/steppenwolf.jpg",
    jazz_dance_hall: "/images/covers/steppenwolf.jpg",
    bedroom_sanctuary: "/images/covers/steppenwolf.jpg",
    masked_ball: "/images/covers/steppenwolf.jpg",
    magic_corridor: "/images/covers/steppenwolf.jpg",
    mountain_hunt: "/images/covers/steppenwolf.jpg",
    chess_room: "/images/covers/steppenwolf.jpg",
    ether_cosmos: "/images/covers/steppenwolf.jpg",
    default: "/images/covers/steppenwolf.jpg"
  },
  'island': {
    pala_cliffs: "/images/covers/island.jpg",
    tropical_jungle: "/images/covers/island.jpg",
    macphail_bungalow: "/images/covers/island.jpg",
    rani_palace: "/images/covers/island.jpg",
    botanical_station: "/images/covers/island.jpg",
    pala_school: "/images/covers/island.jpg",
    temple_sanctuary: "/images/covers/island.jpg",
    hospital_ward: "/images/covers/island.jpg",
    pala_waterfall: "/images/covers/island.jpg",
    moksha_terrace: "/images/covers/island.jpg",
    london_flashback: "/images/covers/island.jpg",
    default: "/images/covers/island.jpg"
  },
  'don-quixote': {
    mancha_study: "/images/covers/don-quixote.jpg",
    mancha_plains: "/images/covers/don-quixote.jpg",
    windmill_hills: "/images/covers/don-quixote.jpg",
    country_inn: "/images/covers/don-quixote.jpg",
    sierra_morena: "/images/covers/don-quixote.jpg",
    forest_road: "/images/covers/don-quixote.jpg",
    village_square: "/images/covers/don-quixote.jpg",
    montesinos_cave: "/images/covers/don-quixote.jpg",
    ducal_palace: "/images/covers/don-quixote.jpg",
    palace_gardens: "/images/covers/don-quixote.jpg",
    barataria_court: "/images/covers/don-quixote.jpg",
    barcelona_shore: "/images/covers/don-quixote.jpg",
    river_ebro: "/images/covers/don-quixote.jpg",
    default: "/images/covers/don-quixote.jpg"
  },
  'the-tempest': {
    tempest_ship: "/images/covers/the-tempest.jpg",
    stormy_sea: "/images/covers/the-tempest.jpg",
    prospero_cell: "/images/covers/the-tempest.jpg",
    enchanted_shore: "/images/covers/the-tempest.jpg",
    rocky_island: "/images/covers/the-tempest.jpg",
    island_grove: "/images/covers/the-tempest.jpg",
    enchanted_glade: "/images/covers/the-tempest.jpg",
    masque_sky: "/images/covers/the-tempest.jpg",
    default: "/images/covers/the-tempest.jpg"
  },
  'essays-of-mark-twain': {
    stormfield_study: "/images/covers/essays-of-mark-twain.jpg",
    victorian_parlor: "/images/covers/essays-of-mark-twain.jpg",
    mississippi_river: "/images/covers/essays-of-mark-twain.jpg",
    lecture_hall: "/images/covers/essays-of-mark-twain.jpg",
    village_street: "/images/covers/essays-of-mark-twain.jpg",
    country_garden: "/images/covers/essays-of-mark-twain.jpg",
    quiet_window: "/images/covers/essays-of-mark-twain.jpg",
    alpine_meadow: "/images/covers/essays-of-mark-twain.jpg",
    opera_hall: "/images/covers/essays-of-mark-twain.jpg",
    winter_express: "/images/covers/essays-of-mark-twain.jpg",
    default: "/images/covers/essays-of-mark-twain.jpg"
  },
  'collected-short-stories-mark-twain': {
    calaveras_tavern: "/images/covers/collected-short-stories-mark-twain.jpg",
    victorian_parlor: "/images/covers/collected-short-stories-mark-twain.jpg",
    frontier_cabin: "/images/covers/collected-short-stories-mark-twain.jpg",
    town_hall: "/images/covers/collected-short-stories-mark-twain.jpg",
    city_newsroom: "/images/covers/collected-short-stories-mark-twain.jpg",
    garden_of_eden: "/images/covers/collected-short-stories-mark-twain.jpg",
    austrian_village: "/images/covers/collected-short-stories-mark-twain.jpg",
    winter_railway: "/images/covers/collected-short-stories-mark-twain.jpg",
    roman_studio: "/images/covers/collected-short-stories-mark-twain.jpg",
    mississippi_porch: "/images/covers/collected-short-stories-mark-twain.jpg",
    default: "/images/covers/collected-short-stories-mark-twain.jpg"
  },
  'synchronicity': {
    kusnacht_study: "/images/covers/synchronicity.jpg",
    kusnacht_window: "/images/covers/synchronicity.jpg",
    bollingen_tower: "/images/covers/synchronicity.jpg",
    zurich_institute: "/images/covers/synchronicity.jpg",
    eranos_terrace: "/images/covers/synchronicity.jpg",
    cosmic_quaternio: "/images/covers/synchronicity.jpg",
    stockholm_harbor: "/images/covers/synchronicity.jpg",
    default: "/images/covers/synchronicity.jpg"
  },
  'andersen-fairy-tales': {
    ocean_depths: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Focean_depths.jpg",
    coastal_shore: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fcoastal_shore.jpg",
    witch_cavern: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fwitch_cavern.jpg",
    royal_palace: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Froyal_palace.jpg",
    palace_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fpalace_garden.jpg",
    country_pond: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fcountry_pond.jpg",
    farmyard: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Ffarmyard.jpg",
    snowy_town: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fsnowy_town.jpg",
    ice_palace: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fice_palace.jpg",
    enchanted_forest: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fenchanted_forest.jpg",
    fairy_cottage: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Ffairy_cottage.jpg",
    castle_tower: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fcastle_tower.jpg",
    village_square: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fvillage_square.jpg",
    parlor_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fparlor_room.jpg",
    church_sanctuary: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fchurch_sanctuary.jpg",
    summer_meadow: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fsummer_meadow.jpg",
    starlit_sky: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fstarlit_sky.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fandersen-fairy-tales%2Fdefault.jpg"
  },
  'robinson-crusoe': {
    york_home: "/images/covers/robinson-crusoe.jpg",
    parlor_room: "/images/covers/robinson-crusoe.jpg",
    english_harbor: "/images/covers/robinson-crusoe.jpg",
    open_ocean: "/images/covers/robinson-crusoe.jpg",
    shipwreck_shore: "/images/covers/robinson-crusoe.jpg",
    island_beach: "/images/covers/robinson-crusoe.jpg",
    island_forest: "/images/covers/robinson-crusoe.jpg",
    island_clearing: "/images/covers/robinson-crusoe.jpg",
    island_creek: "/images/covers/robinson-crusoe.jpg",
    island_cavern: "/images/covers/robinson-crusoe.jpg",
    goat_pasture: "/images/covers/robinson-crusoe.jpg",
    homestead_hut: "/images/covers/robinson-crusoe.jpg",
    river_cabin: "/images/covers/robinson-crusoe.jpg",
    island_sunset: "/images/covers/robinson-crusoe.jpg",
    foggy_coast: "/images/covers/robinson-crusoe.jpg",
    starlit_sky: "/images/covers/robinson-crusoe.jpg",
    pirate_port: "/images/covers/robinson-crusoe.jpg",
    pyrenees_snow: "/images/covers/robinson-crusoe.jpg",
    default: "/images/covers/robinson-crusoe.jpg"
  },
  'ficciones': {
    buenos_aires_study: "/images/covers/ficciones.jpg",
    adrogue_inn: "/images/covers/ficciones.jpg",
    nimes_salon: "/images/covers/ficciones.jpg",
    ruined_temple: "/images/covers/ficciones.jpg",
    fire_temple: "/images/covers/ficciones.jpg",
    babylon_arcade: "/images/covers/ficciones.jpg",
    babylon_labyrinth: "/images/covers/ficciones.jpg",
    irish_parlor: "/images/covers/ficciones.jpg",
    babel_library: "/images/covers/ficciones.jpg",
    babel_spiral: "/images/covers/ficciones.jpg",
    english_train: "/images/covers/ficciones.jpg",
    forking_garden: "/images/covers/ficciones.jpg",
    uruguay_estancia: "/images/covers/ficciones.jpg",
    dark_cottage: "/images/covers/ficciones.jpg",
    pampas_tavern: "/images/covers/ficciones.jpg",
    dublin_safe_house: "/images/covers/ficciones.jpg",
    dublin_square: "/images/covers/ficciones.jpg",
    kilkenny_theater: "/images/covers/ficciones.jpg",
    buenos_aires_street: "/images/covers/ficciones.jpg",
    villa_belvedere: "/images/covers/ficciones.jpg",
    prague_courtyard: "/images/covers/ficciones.jpg",
    pampas_horizon: "/images/covers/ficciones.jpg",
    default: "/images/covers/ficciones.jpg"
  },
  'el-aleph': {
    london_bookshop: "/images/covers/el-aleph.jpg",
    desert_ruins: "/images/covers/el-aleph.jpg",
    mediterranean_shore: "/images/covers/el-aleph.jpg",
    border_tavern: "/images/covers/el-aleph.jpg",
    border_estancia: "/images/covers/el-aleph.jpg",
    monastic_library: "/images/covers/el-aleph.jpg",
    forest_clearing: "/images/covers/el-aleph.jpg",
    ravenna_gate: "/images/covers/el-aleph.jpg",
    pampas_post: "/images/covers/el-aleph.jpg",
    pampas_night: "/images/covers/el-aleph.jpg",
    port_tenement: "/images/covers/el-aleph.jpg",
    textile_mill: "/images/covers/el-aleph.jpg",
    cretan_labyrinth: "/images/covers/el-aleph.jpg",
    entre_rios_ranch: "/images/covers/el-aleph.jpg",
    prison_cell: "/images/covers/el-aleph.jpg",
    cordoba_patio: "/images/covers/el-aleph.jpg",
    constitucion_cafe: "/images/covers/el-aleph.jpg",
    stone_dungeon: "/images/covers/el-aleph.jpg",
    garay_parlor: "/images/covers/el-aleph.jpg",
    garay_cellar: "/images/covers/el-aleph.jpg",
    default: "/images/covers/el-aleph.jpg"
  },
  'autobiography-of-benjamin-franklin': {
    twyford_study: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    boston_printshop: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    new_york_harbor: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    philadelphia_street: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    philadelphia_printshop: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    london_printshop: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    junto_club: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    moral_ledger: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    public_library: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    city_hall_assembly: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    frontiers_encampment: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    royal_society_hall: "/images/covers/autobiography-of-benjamin-franklin.jpg",
    default: "/images/covers/autobiography-of-benjamin-franklin.jpg"
  },
  'caged-bird-sings': {
    stamps_depot: "/images/covers/caged-bird-sings.jpg",
    wm_johnson_store: "/images/covers/caged-bird-sings.jpg",
    church_tabernacle: "/images/covers/caged-bird-sings.jpg",
    store_front_porch: "/images/covers/caged-bird-sings.jpg",
    st_louis_apartment: "/images/covers/caged-bird-sings.jpg",
    st_louis_courthouse: "/images/covers/caged-bird-sings.jpg",
    mrs_flowers_parlor: "/images/covers/caged-bird-sings.jpg",
    cullinan_kitchen: "/images/covers/caged-bird-sings.jpg",
    lafayette_auditorium: "/images/covers/caged-bird-sings.jpg",
    bay_area_ferry: "/images/covers/caged-bird-sings.jpg",
    baja_coastal_road: "/images/covers/caged-bird-sings.jpg",
    sf_streetcar_barn: "/images/covers/caged-bird-sings.jpg",
    sf_bedroom_dawn: "/images/covers/caged-bird-sings.jpg",
    default: "/images/covers/caged-bird-sings.jpg"
  },
  'mrs-dalloway': {
    westminster_walk: "/images/covers/mrs-dalloway.jpg",
    bond_street_motor: "/images/covers/mrs-dalloway.jpg",
    skywriting_clouds: "/images/covers/mrs-dalloway.jpg",
    bourton_hall: "/images/covers/mrs-dalloway.jpg",
    westminster_drawing_room: "/images/covers/mrs-dalloway.jpg",
    trafalgar_square: "/images/covers/mrs-dalloway.jpg",
    regents_park_bench: "/images/covers/mrs-dalloway.jpg",
    regents_park_tube: "/images/covers/mrs-dalloway.jpg",
    bloomsbury_lodgings: "/images/covers/mrs-dalloway.jpg",
    harley_street_office: "/images/covers/mrs-dalloway.jpg",
    lady_bruton_dining: "/images/covers/mrs-dalloway.jpg",
    army_navy_stores: "/images/covers/mrs-dalloway.jpg",
    strand_omnibus: "/images/covers/mrs-dalloway.jpg",
    bloomsbury_hotel: "/images/covers/mrs-dalloway.jpg",
    westminster_side_room: "/images/covers/mrs-dalloway.jpg",
    default: "/images/covers/mrs-dalloway.jpg"
  },
  'wherever-you-go': {
    clinic_circle: "/images/covers/wherever-you-go.jpg",
    morning_pond: "/images/covers/wherever-you-go.jpg",
    city_commute: "/images/covers/wherever-you-go.jpg",
    kitchen_kettle: "/images/covers/wherever-you-go.jpg",
    mountain_overlook: "/images/covers/wherever-you-go.jpg",
    autumn_path: "/images/covers/wherever-you-go.jpg",
    potter_studio: "/images/covers/wherever-you-go.jpg",
    hospital_corridor: "/images/covers/wherever-you-go.jpg",
    default: "/images/covers/wherever-you-go.jpg"
  },
  'problem-solving-group-therapy': {
    therapy_circle: "/images/covers/problem-solving-group-therapy.jpg",
    whiteboard_studio: "/images/covers/problem-solving-group-therapy.jpg",
    community_library: "/images/covers/problem-solving-group-therapy.jpg",
    workplace_locker: "/images/covers/problem-solving-group-therapy.jpg",
    coffee_break_hall: "/images/covers/problem-solving-group-therapy.jpg",
    family_kitchen: "/images/covers/problem-solving-group-therapy.jpg",
    evening_porch: "/images/covers/problem-solving-group-therapy.jpg",
    morning_park: "/images/covers/problem-solving-group-therapy.jpg",
    default: "/images/covers/problem-solving-group-therapy.jpg"
  },
  'a-chosen-faith': {
    all_souls_sanctuary: "/images/covers/a-chosen-faith.jpg",
    historic_meetinghouse: "/images/covers/a-chosen-faith.jpg",
    fellowship_hearth: "/images/covers/a-chosen-faith.jpg",
    neighborhood_soup_kitchen: "/images/covers/a-chosen-faith.jpg",
    cathedral_prisms: "/images/covers/a-chosen-faith.jpg",
    science_observatory: "/images/covers/a-chosen-faith.jpg",
    coastal_meadow: "/images/covers/a-chosen-faith.jpg",
    chalice_courtyard: "/images/covers/a-chosen-faith.jpg",
    default: "/images/covers/a-chosen-faith.jpg"
  },
  'romance-of-the-three-kingdoms': {
    peach_garden: "/images/covers/romance-of-the-three-kingdoms.jpg",
    han_court: "/images/covers/romance-of-the-three-kingdoms.jpg",
    luoyang_gate: "/images/covers/romance-of-the-three-kingdoms.jpg",
    imperial_banquet: "/images/covers/romance-of-the-three-kingdoms.jpg",
    guandu_camp: "/images/covers/romance-of-the-three-kingdoms.jpg",
    cottage_snow: "/images/covers/romance-of-the-three-kingdoms.jpg",
    yangtze_fleet: "/images/covers/romance-of-the-three-kingdoms.jpg",
    red_cliffs_blazing: "/images/covers/romance-of-the-three-kingdoms.jpg",
    jingzhou_citadel: "/images/covers/romance-of-the-three-kingdoms.jpg",
    shu_citadel: "/images/covers/romance-of-the-three-kingdoms.jpg",
    hanzhong_valley: "/images/covers/romance-of-the-three-kingdoms.jpg",
    wuzhang_camp: "/images/covers/romance-of-the-three-kingdoms.jpg",
    mountain_pass: "/images/covers/romance-of-the-three-kingdoms.jpg",
    default: "/images/covers/romance-of-the-three-kingdoms.jpg"
  },
  'incomplete-nature': {
    tea_courtyard: "/images/covers/incomplete-nature.jpg",
    berkeley_seminar: "/images/covers/incomplete-nature.jpg",
    automaton_workshop: "/images/covers/incomplete-nature.jpg",
    thermodynamics_lab: "/images/covers/incomplete-nature.jpg",
    river_eddy: "/images/covers/incomplete-nature.jpg",
    protocell_bench: "/images/covers/incomplete-nature.jpg",
    telegraph_observatory: "/images/covers/incomplete-nature.jpg",
    pine_ridge: "/images/covers/incomplete-nature.jpg",
    neural_atrium: "/images/covers/incomplete-nature.jpg",
    bay_twilight: "/images/covers/incomplete-nature.jpg",
    default: "/images/covers/incomplete-nature.jpg"
  },
  'godel-escher-bach': {
    potsdam_hall: "/images/covers/godel-escher-bach.jpg",
    formal_study: "/images/covers/godel-escher-bach.jpg",
    crab_parlor: "/images/covers/godel-escher-bach.jpg",
    escher_gallery: "/images/covers/godel-escher-bach.jpg",
    zen_garden: "/images/covers/godel-escher-bach.jpg",
    pine_anthill: "/images/covers/godel-escher-bach.jpg",
    calculating_engine: "/images/covers/godel-escher-bach.jpg",
    default: "/images/covers/godel-escher-bach.jpg"
  },
  'surfaces-and-essences': {
    bloomington_study: "/images/covers/surfaces-and-essences.jpg",
    paris_cafe: "/images/covers/surfaces-and-essences.jpg",
    family_kitchen: "/images/covers/surfaces-and-essences.jpg",
    concept_archive: "/images/covers/surfaces-and-essences.jpg",
    courtroom_forum: "/images/covers/surfaces-and-essences.jpg",
    atelier_workshop: "/images/covers/surfaces-and-essences.jpg",
    elementary_classroom: "/images/covers/surfaces-and-essences.jpg",
    physics_observatory: "/images/covers/surfaces-and-essences.jpg",
    campus_quad: "/images/covers/surfaces-and-essences.jpg",
    default: "/images/covers/surfaces-and-essences.jpg"
  },
  'harry-potter-philosophers-stone': {
    privet_drive: "/images/covers/harry-potter-philosophers-stone.jpg",
    sea_shack: "/images/covers/harry-potter-philosophers-stone.jpg",
    diagon_alley: "/images/covers/harry-potter-philosophers-stone.jpg",
    hogwarts_express: "/images/covers/harry-potter-philosophers-stone.jpg",
    great_hall: "/images/covers/harry-potter-philosophers-stone.jpg",
    potions_dungeon: "/images/covers/harry-potter-philosophers-stone.jpg",
    quidditch_pitch: "/images/covers/harry-potter-philosophers-stone.jpg",
    hogwarts_corridor: "/images/covers/harry-potter-philosophers-stone.jpg",
    mirror_erised: "/images/covers/harry-potter-philosophers-stone.jpg",
    hagrid_hut: "/images/covers/harry-potter-philosophers-stone.jpg",
    forbidden_forest: "/images/covers/harry-potter-philosophers-stone.jpg",
    underground_chambers: "/images/covers/harry-potter-philosophers-stone.jpg",
    chessboard_chamber: "/images/covers/harry-potter-philosophers-stone.jpg",
    default: "/images/covers/harry-potter-philosophers-stone.jpg"
  },
  'harry-potter-chamber-of-secrets': {
    privet_drive: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    burrow_kitchen: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    whomping_willow: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    hogwarts_corridor: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    great_hall: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    potions_dungeon: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    forbidden_forest: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    chamber_of_secrets: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    dumbledore_office: "/images/covers/harry-potter-chamber-of-secrets.jpg",
    default: "/images/covers/harry-potter-chamber-of-secrets.jpg"
  },
  'harry-potter-prisoner-of-azkaban': {
    knight_bus: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    hogwarts_express: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    divination_tower: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    hogsmeade_village: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    hogwarts_corridor: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    shrieking_shack: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    black_lake: "/images/covers/harry-potter-prisoner-of-azkaban.jpg",
    default: "/images/covers/harry-potter-prisoner-of-azkaban.jpg"
  },
  'harry-potter-goblet-of-fire': {
    quidditch_cup_camp: "/images/covers/harry-potter-goblet-of-fire.jpg",
    great_hall: "/images/covers/harry-potter-goblet-of-fire.jpg",
    dragon_arena: "/images/covers/harry-potter-goblet-of-fire.jpg",
    yule_ball: "/images/covers/harry-potter-goblet-of-fire.jpg",
    black_lake: "/images/covers/harry-potter-goblet-of-fire.jpg",
    hedge_maze: "/images/covers/harry-potter-goblet-of-fire.jpg",
    little_hangleton_graveyard: "/images/covers/harry-potter-goblet-of-fire.jpg",
    dumbledore_office: "/images/covers/harry-potter-goblet-of-fire.jpg",
    default: "/images/covers/harry-potter-goblet-of-fire.jpg"
  },
  'harry-potter-order-of-the-phoenix': {
    privet_drive: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    grimmauld_place: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    ministry_atrium: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    great_hall: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    hogwarts_corridor: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    room_of_requirement: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    department_of_mysteries: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    dumbledore_office: "/images/covers/harry-potter-order-of-the-phoenix.jpg",
    default: "/images/covers/harry-potter-order-of-the-phoenix.jpg"
  },
  'harry-potter-half-blood-prince': {
    spinners_end: "/images/covers/harry-potter-half-blood-prince.jpg",
    dumbledore_office: "/images/covers/harry-potter-half-blood-prince.jpg",
    potions_dungeon: "/images/covers/harry-potter-half-blood-prince.jpg",
    hogwarts_corridor: "/images/covers/harry-potter-half-blood-prince.jpg",
    hagrid_hut: "/images/covers/harry-potter-half-blood-prince.jpg",
    coastal_sea_cave: "/images/covers/harry-potter-half-blood-prince.jpg",
    astronomy_tower: "/images/covers/harry-potter-half-blood-prince.jpg",
    black_lake: "/images/covers/harry-potter-half-blood-prince.jpg",
    default: "/images/covers/harry-potter-half-blood-prince.jpg"
  },
  'harry-potter-deathly-hallows': {
    burrow_kitchen: "/images/covers/harry-potter-deathly-hallows.jpg",
    forest_dean: "/images/covers/harry-potter-deathly-hallows.jpg",
    shell_cottage: "/images/covers/harry-potter-deathly-hallows.jpg",
    gringotts_vaults: "/images/covers/harry-potter-deathly-hallows.jpg",
    great_hall: "/images/covers/harry-potter-deathly-hallows.jpg",
    dumbledore_office: "/images/covers/harry-potter-deathly-hallows.jpg",
    forbidden_forest: "/images/covers/harry-potter-deathly-hallows.jpg",
    kings_cross_mist: "/images/covers/harry-potter-deathly-hallows.jpg",
    hogwarts_battlefield: "/images/covers/harry-potter-deathly-hallows.jpg",
    default: "/images/covers/harry-potter-deathly-hallows.jpg"
  },
  'all-the-light-we-cannot-see': {
    paris_museum: "/images/covers/all-the-light-we-cannot-see.jpg",
    zollverein_coal_town: "/images/covers/all-the-light-we-cannot-see.jpg",
    paris_archive_cellar: "/images/covers/all-the-light-we-cannot-see.jpg",
    saint_malo_townhouse: "/images/covers/all-the-light-we-cannot-see.jpg",
    saint_malo_coast: "/images/covers/all-the-light-we-cannot-see.jpg",
    schulpforta_academy: "/images/covers/all-the-light-we-cannot-see.jpg",
    eastern_front_ruins: "/images/covers/all-the-light-we-cannot-see.jpg",
    siege_cellar: "/images/covers/all-the-light-we-cannot-see.jpg",
    postwar_paris: "/images/covers/all-the-light-we-cannot-see.jpg",
    default: "/images/covers/all-the-light-we-cannot-see.jpg"
  },
  'synergistic-selection': {
    institute_study: "/images/covers/synergistic-selection.jpg",
    microbiology_lab: "/images/covers/synergistic-selection.jpg",
    coral_reef_field: "/images/covers/synergistic-selection.jpg",
    forest_apiary: "/images/covers/synergistic-selection.jpg",
    paleo_savanna: "/images/covers/synergistic-selection.jpg",
    hearth_camp: "/images/covers/synergistic-selection.jpg",
    ancient_granary: "/images/covers/synergistic-selection.jpg",
    global_summit_hall: "/images/covers/synergistic-selection.jpg",
    default: "/images/covers/synergistic-selection.jpg"
  },
  'nonviolent-communication': {
    conservatory_workshop: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Fconservatory_workshop.jpg",
    family_kitchen: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Ffamily_kitchen.jpg",
    school_hallway: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Fschool_hallway.jpg",
    design_studio: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Fdesign_studio.jpg",
    quiet_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Fquiet_garden.jpg",
    community_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Fcommunity_hall.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fnonviolent-communication%2Fconservatory_workshop.jpg"
  },
  'the-courage-to-be-disliked': {
    autumn_path: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Fautumn_path.jpg",
    philosopher_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Fphilosopher_study.jpg",
    university_library: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Funiversity_library.jpg",
    riverside_cafe: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Friverside_cafe.jpg",
    courtyard_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Fcourtyard_garden.jpg",
    morning_bridge: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Fmorning_bridge.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-courage-to-be-disliked%2Fphilosopher_study.jpg"
  },
  'theory-and-practice-of-group-psychotherapy': {
    therapy_circle: "/images/covers/theory-and-practice-of-group-psychotherapy.jpg",
    supervision_office: "/images/covers/theory-and-practice-of-group-psychotherapy.jpg",
    intake_room: "/images/covers/theory-and-practice-of-group-psychotherapy.jpg",
    clinic_courtyard: "/images/covers/theory-and-practice-of-group-psychotherapy.jpg",
    seminar_hall: "/images/covers/theory-and-practice-of-group-psychotherapy.jpg",
    default: "/images/covers/theory-and-practice-of-group-psychotherapy.jpg"
  },
  'economy-and-society': {
    heidelberg_study: "/images/covers/economy-and-society.jpg",
    salon_veranda: "/images/covers/economy-and-society.jpg",
    municipal_archive: "/images/covers/economy-and-society.jpg",
    university_lecture_hall: "/images/covers/economy-and-society.jpg",
    river_promenade: "/images/covers/economy-and-society.jpg",
    default: "/images/covers/economy-and-society.jpg"
  },
  'how-to-win-friends-and-influence-people': {
    carnegie_hall_seminar: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Fcarnegie_hall_seminar.jpg",
    manhattan_printshop: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Fmanhattan_printshop.jpg",
    hotel_lobby_lounge: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Fhotel_lobby_lounge.jpg",
    architectural_office: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Farchitectural_office.jpg",
    family_dining_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Ffamily_dining_room.jpg",
    banquet_ballroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Fbanquet_ballroom.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fhow-to-win-friends-and-influence-people%2Fhotel_lobby_lounge.jpg"
  },
  'hitchhikers-guide-to-the-galaxy': {
    english_cottage_mud: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    english_country_pub: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    vogon_cargo_hold: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    vogon_poetry_chamber: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    heart_of_gold_corridor: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    heart_of_gold_bridge: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    magrathea_cavern: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    deep_thought_chamber: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    starlight_docking_bay: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg",
    default: "/images/covers/hitchhikers-guide-to-the-galaxy.jpg"
  },
  'the-hero-with-a-thousand-faces': {
    seminar_library: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    misty_forest_gate: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    ancient_shore_whale: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    labyrinth_torch_hall: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    mountain_sanctuary_dawn: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    sea_cliff_bridge: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    starry_observatory_terrace: "/images/covers/the-hero-with-a-thousand-faces.jpg",
    default: "/images/covers/the-hero-with-a-thousand-faces.jpg"
  },
  'doctor-faustus': {
    wittenberg_study: "/images/covers/doctor-faustus.jpg",
    summoning_grove: "/images/covers/doctor-faustus.jpg",
    wittenberg_courtyard: "/images/covers/doctor-faustus.jpg",
    cosmic_observatory: "/images/covers/doctor-faustus.jpg",
    hellish_pageant: "/images/covers/doctor-faustus.jpg",
    rome_banquet: "/images/covers/doctor-faustus.jpg",
    tavern_inn: "/images/covers/doctor-faustus.jpg",
    emperor_court: "/images/covers/doctor-faustus.jpg",
    vanholt_hall: "/images/covers/doctor-faustus.jpg",
    wittenberg_midnight: "/images/covers/doctor-faustus.jpg",
    default: "/images/covers/doctor-faustus.jpg"
  },
  'metamorphoses': {
    olympus_heavens: "/images/covers/metamorphoses.jpg",
    primordial_sea: "/images/covers/metamorphoses.jpg",
    laurel_riverbank: "/images/covers/metamorphoses.jpg",
    chariot_of_fire: "/images/covers/metamorphoses.jpg",
    woodland_spring: "/images/covers/metamorphoses.jpg",
    theban_palace: "/images/covers/metamorphoses.jpg",
    aegean_cliffs: "/images/covers/metamorphoses.jpg",
    underworld_hades: "/images/covers/metamorphoses.jpg",
    troy_shoreline: "/images/covers/metamorphoses.jpg",
    roman_temple: "/images/covers/metamorphoses.jpg",
    default: "/images/covers/metamorphoses.jpg"
  },
  'divine-comedy': {
    dark_wood: "/images/covers/divine-comedy.jpg",
    gate_of_hell: "/images/covers/divine-comedy.jpg",
    infernal_whirlwind: "/images/covers/divine-comedy.jpg",
    city_of_dis: "/images/covers/divine-comedy.jpg",
    malebolge_flames: "/images/covers/divine-comedy.jpg",
    frozen_cocytus: "/images/covers/divine-comedy.jpg",
    purgatory_shore: "/images/covers/divine-comedy.jpg",
    mountain_terraces: "/images/covers/divine-comedy.jpg",
    earthly_paradise: "/images/covers/divine-comedy.jpg",
    planetary_spheres: "/images/covers/divine-comedy.jpg",
    celestial_cross: "/images/covers/divine-comedy.jpg",
    empyrean_rose: "/images/covers/divine-comedy.jpg",
    default: "/images/covers/divine-comedy.jpg"
  },
  'leaves-of-grass': {
    meadow_grass: "/images/covers/leaves-of-grass.jpg",
    paumanok_shore: "/images/covers/leaves-of-grass.jpg",
    calamus_pond: "/images/covers/leaves-of-grass.jpg",
    open_road: "/images/covers/leaves-of-grass.jpg",
    brooklyn_ferry: "/images/covers/leaves-of-grass.jpg",
    redwood_forest: "/images/covers/leaves-of-grass.jpg",
    battlefield_dusk: "/images/covers/leaves-of-grass.jpg",
    lilac_dooryard: "/images/covers/leaves-of-grass.jpg",
    autumn_rivulets: "/images/covers/leaves-of-grass.jpg",
    ocean_voyage: "/images/covers/leaves-of-grass.jpg",
    starry_night: "/images/covers/leaves-of-grass.jpg",
    twilight_parting: "/images/covers/leaves-of-grass.jpg",
    default: "/images/covers/leaves-of-grass.jpg"
  },
  'poems-of-emily-dickinson': {
    amherst_window: "/images/covers/poems-of-emily-dickinson.jpg",
    autumn_orchard: "/images/covers/poems-of-emily-dickinson.jpg",
    meadow_bees: "/images/covers/poems-of-emily-dickinson.jpg",
    twilight_chariot: "/images/covers/poems-of-emily-dickinson.jpg",
    winter_slant: "/images/covers/poems-of-emily-dickinson.jpg",
    spring_garden: "/images/covers/poems-of-emily-dickinson.jpg",
    candlelit_fascicles: "/images/covers/poems-of-emily-dickinson.jpg",
    eternity_sea: "/images/covers/poems-of-emily-dickinson.jpg",
    default: "/images/covers/poems-of-emily-dickinson.jpg"
  },
  'maps-of-meaning': {
    harvard_lecture_hall: "/images/covers/maps-of-meaning.jpg",
    university_seminar: "/images/covers/maps-of-meaning.jpg",
    neuroscience_lab: "/images/covers/maps-of-meaning.jpg",
    threshold_archway: "/images/covers/maps-of-meaning.jpg",
    babylonian_gallery: "/images/covers/maps-of-meaning.jpg",
    egyptian_hall: "/images/covers/maps-of-meaning.jpg",
    historical_archive: "/images/covers/maps-of-meaning.jpg",
    candlelit_study: "/images/covers/maps-of-meaning.jpg",
    default: "/images/covers/maps-of-meaning.jpg"
  },
  'tolstoy-biography': {
    yasnaya_polyana_estate: "/images/covers/tolstoy-biography.jpg",
    sevastopol_bastion: "/images/covers/tolstoy-biography.jpg",
    petersburg_salon: "/images/covers/tolstoy-biography.jpg",
    moscow_drawing_room: "/images/covers/tolstoy-biography.jpg",
    candlelit_study: "/images/covers/tolstoy-biography.jpg",
    yasnaya_polyana_forest: "/images/covers/tolstoy-biography.jpg",
    moscow_winter_street: "/images/covers/tolstoy-biography.jpg",
    snowy_birch_avenue: "/images/covers/tolstoy-biography.jpg",
    astapovo_station: "/images/covers/tolstoy-biography.jpg",
    default: "/images/covers/tolstoy-biography.jpg"
  },
  'infinite-jest': {
    arizona_admissions_room: "/images/covers/infinite-jest.jpg",
    enfield_tennis_courts: "/images/covers/infinite-jest.jpg",
    academy_underground_tunnels: "/images/covers/infinite-jest.jpg",
    tucson_desert_outcrop: "/images/covers/infinite-jest.jpg",
    ennet_house_kitchen: "/images/covers/infinite-jest.jpg",
    boston_recovery_hall: "/images/covers/infinite-jest.jpg",
    film_projection_room: "/images/covers/infinite-jest.jpg",
    eschaton_courts: "/images/covers/infinite-jest.jpg",
    boston_hospital_ward: "/images/covers/infinite-jest.jpg",
    enfield_hilltop_dusk: "/images/covers/infinite-jest.jpg",
    default: "/images/covers/infinite-jest.jpg"
  },
  'the-invisible-man': {
    iping_snowy_lane: "/images/covers/the-invisible-man.jpg",
    coach_and_horses_parlour: "/images/covers/the-invisible-man.jpg",
    iping_vicarage: "/images/covers/the-invisible-man.jpg",
    sussex_downs: "/images/covers/the-invisible-man.jpg",
    port_stowe_bench: "/images/covers/the-invisible-man.jpg",
    jolly_cricketers_inn: "/images/covers/the-invisible-man.jpg",
    kemp_study_belvedere: "/images/covers/the-invisible-man.jpg",
    london_lodgings: "/images/covers/the-invisible-man.jpg",
    burdock_street: "/images/covers/the-invisible-man.jpg",
    default: "/images/covers/the-invisible-man.jpg"
  },
  'invisible-man': {
    harlem_light_cellar: "/images/covers/invisible-man.jpg",
    southern_ballroom: "/images/covers/invisible-man.jpg",
    college_campus_drive: "/images/covers/invisible-man.jpg",
    golden_day_tavern: "/images/covers/invisible-man.jpg",
    bledsoe_office: "/images/covers/invisible-man.jpg",
    liberty_paints_basement: "/images/covers/invisible-man.jpg",
    mary_rambo_parlor: "/images/covers/invisible-man.jpg",
    harlem_eviction_street: "/images/covers/invisible-man.jpg",
    brotherhood_hall: "/images/covers/invisible-man.jpg",
    harlem_riot_night: "/images/covers/invisible-man.jpg",
    default: "/images/covers/invisible-man.jpg"
  },
  'the-bell-jar': {
    manhattan_summer_street: "/images/covers/the-bell-jar.jpg",
    amazon_hotel_rooftop: "/images/covers/the-bell-jar.jpg",
    magazine_editorial_office: "/images/covers/the-bell-jar.jpg",
    sanatorium_snow_hill: "/images/covers/the-bell-jar.jpg",
    suburban_boston_porch: "/images/covers/the-bell-jar.jpg",
    dr_gordon_office: "/images/covers/the-bell-jar.jpg",
    private_hospital_garden: "/images/covers/the-bell-jar.jpg",
    dr_nolan_study: "/images/covers/the-bell-jar.jpg",
    hospital_interview_door: "/images/covers/the-bell-jar.jpg",
    default: "/images/covers/the-bell-jar.jpg"
  },
  'paradise-lost': {
    fiery_lake_pandemonium: "/images/covers/paradise-lost.jpg",
    gates_of_chaos: "/images/covers/paradise-lost.jpg",
    celestial_throne: "/images/covers/paradise-lost.jpg",
    garden_of_eden: "/images/covers/paradise-lost.jpg",
    eden_bower: "/images/covers/paradise-lost.jpg",
    heavenly_battlefield: "/images/covers/paradise-lost.jpg",
    cosmic_creation: "/images/covers/paradise-lost.jpg",
    tree_of_knowledge: "/images/covers/paradise-lost.jpg",
    hill_of_visions: "/images/covers/paradise-lost.jpg",
    eastern_gate_eden: "/images/covers/paradise-lost.jpg",
    default: "/images/covers/paradise-lost.jpg"
  },
  'a-wrinkle-in-time': {
    murry_farmhouse_storm: "/images/covers/a-wrinkle-in-time.jpg",
    haunted_woods_house: "/images/covers/a-wrinkle-in-time.jpg",
    uriel_flower_meadow: "/images/covers/a-wrinkle-in-time.jpg",
    happy_medium_cavern: "/images/covers/a-wrinkle-in-time.jpg",
    camazotz_suburb_street: "/images/covers/a-wrinkle-in-time.jpg",
    central_intelligence_hall: "/images/covers/a-wrinkle-in-time.jpg",
    transparent_prism_vault: "/images/covers/a-wrinkle-in-time.jpg",
    ixchel_misty_garden: "/images/covers/a-wrinkle-in-time.jpg",
    camazotz_dome_chamber: "/images/covers/a-wrinkle-in-time.jpg",
    murry_vegetable_garden: "/images/covers/a-wrinkle-in-time.jpg",
    default: "/images/covers/a-wrinkle-in-time.jpg"
  },
  'ulysses': {
    martello_tower: "/images/covers/ulysses.jpg",
    dalkey_school: "/images/covers/ulysses.jpg",
    sandymount_strand: "/images/covers/ulysses.jpg",
    eccles_street_home: "/images/covers/ulysses.jpg",
    dublin_streets: "/images/covers/ulysses.jpg",
    glasnevin_cemetery: "/images/covers/ulysses.jpg",
    newspaper_office: "/images/covers/ulysses.jpg",
    national_library: "/images/covers/ulysses.jpg",
    ormond_bar: "/images/covers/ulysses.jpg",
    kiernan_pub: "/images/covers/ulysses.jpg",
    holles_hospital: "/images/covers/ulysses.jpg",
    nighttown_alley: "/images/covers/ulysses.jpg",
    cabman_shelter: "/images/covers/ulysses.jpg",
    eccles_bedroom: "/images/covers/ulysses.jpg",
    default: "/images/covers/ulysses.jpg"
  },
  'the-death-of-the-beautiful-deer': {
    krocehlavy_pond: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    prague_apartment: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    electrolux_showroom: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    bohemian_countryside: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    berounka_river: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    krivoklat_forest: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    bustehrad_cottage: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    bustehrad_pond: "/images/covers/the-death-of-the-beautiful-deer.jpg",
    default: "/images/covers/the-death-of-the-beautiful-deer.jpg"
  },
  'the-drama-of-the-gifted-child': {
    zurich_consulting_room: "/images/covers/the-drama-of-the-gifted-child.jpg",
    childhood_parlor: "/images/covers/the-drama-of-the-gifted-child.jpg",
    concert_hall_backstage: "/images/covers/the-drama-of-the-gifted-child.jpg",
    architect_studio: "/images/covers/the-drama-of-the-gifted-child.jpg",
    psychoanalytic_seminar: "/images/covers/the-drama-of-the-gifted-child.jpg",
    autumn_lakefront: "/images/covers/the-drama-of-the-gifted-child.jpg",
    quiet_garden_bench: "/images/covers/the-drama-of-the-gifted-child.jpg",
    default: "/images/covers/the-drama-of-the-gifted-child.jpg"
  },
  'the-body-never-lies': {
    zurich_library_study: "/images/covers/the-body-never-lies.jpg",
    prague_writing_desk: "/images/covers/the-body-never-lies.jpg",
    weimar_theater_chamber: "/images/covers/the-body-never-lies.jpg",
    bloomsbury_parlor: "/images/covers/the-body-never-lies.jpg",
    paris_rainy_garret: "/images/covers/the-body-never-lies.jpg",
    clinic_examination_room: "/images/covers/the-body-never-lies.jpg",
    autumn_hillside_walk: "/images/covers/the-body-never-lies.jpg",
    default: "/images/covers/the-body-never-lies.jpg"
  },
  'the-myth-of-normal': {
    vancouver_study: "/images/covers/the-myth-of-normal.jpg",
    hospital_breakroom: "/images/covers/the-myth-of-normal.jpg",
    downtown_clinic: "/images/covers/the-myth-of-normal.jpg",
    family_nursery: "/images/covers/the-myth-of-normal.jpg",
    glass_tower_office: "/images/covers/the-myth-of-normal.jpg",
    coastal_greenhouse: "/images/covers/the-myth-of-normal.jpg",
    cedar_shoreline: "/images/covers/the-myth-of-normal.jpg",
    default: "/images/covers/the-myth-of-normal.jpg"
  },
  'the-symbolic-and-the-real': {
    dialogue_house_salon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Fdialogue_house_salon.jpg",
    twilight_forest_pool: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Ftwilight_forest_pool.jpg",
    manhattan_rainy_study: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Fmanhattan_rainy_study.jpg",
    artist_loft_dusk: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Fartist_loft_dusk.jpg",
    quiet_chapel_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Fquiet_chapel_garden.jpg",
    autumn_hudson_overlook: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Fautumn_hudson_overlook.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-symbolic-and-the-real%2Ftwilight_forest_pool.jpg"
  },
  'how-i-came-to-know-fish': {
    berounka_dawn_willows: "/images/covers/how-i-came-to-know-fish.jpg",
    millstream_stone_weir: "/images/covers/how-i-came-to-know-fish.jpg",
    simas_rock_cliff: "/images/covers/how-i-came-to-know-fish.jpg",
    twilight_ferry_dock: "/images/covers/how-i-came-to-know-fish.jpg",
    bustehrad_cottage_hearth: "/images/covers/how-i-came-to-know-fish.jpg",
    bohemian_trout_brook: "/images/covers/how-i-came-to-know-fish.jpg",
    sanatorium_window_dusk: "/images/covers/how-i-came-to-know-fish.jpg",
    misty_carp_pond: "/images/covers/how-i-came-to-know-fish.jpg",
    default: "/images/covers/how-i-came-to-know-fish.jpg"
  },
  'job': {
    uz_estate_courtyard: "/images/covers/job.jpg",
    heavenly_court_clouds: "/images/covers/job.jpg",
    uz_ash_heap: "/images/covers/job.jpg",
    desert_night_vision: "/images/covers/job.jpg",
    cracked_wadi_dusk: "/images/covers/job.jpg",
    mountain_mine_depths: "/images/covers/job.jpg",
    gathering_storm_horizon: "/images/covers/job.jpg",
    whirlwind_tempest_sky: "/images/covers/job.jpg",
    default: "/images/covers/job.jpg"
  },
  'ubik': {
    zurich_moratorium_vault: "/images/covers/ubik.jpg",
    joe_chip_conapt: "/images/covers/ubik.jpg",
    lunar_conference_hall: "/images/covers/ubik.jpg",
    retrograding_hotel_lobby: "/images/covers/ubik.jpg",
    des_moines_hotel_corridor: "/images/covers/ubik.jpg",
    vintage_apothecary_shop: "/images/covers/ubik.jpg",
    decaying_hotel_suite: "/images/covers/ubik.jpg",
    cold_pac_light_horizon: "/images/covers/ubik.jpg",
    default: "/images/covers/ubik.jpg"
  },
  'sophies-world': {
    clover_street_garden: "/images/covers/sophies-world.jpg",
    ancient_athens_agora: "/images/covers/sophies-world.jpg",
    majors_forest_cabin: "/images/covers/sophies-world.jpg",
    old_stone_church: "/images/covers/sophies-world.jpg",
    alberto_attic_study: "/images/covers/sophies-world.jpg",
    lillesand_harbor_bedroom: "/images/covers/sophies-world.jpg",
    nordic_cafe_terrace: "/images/covers/sophies-world.jpg",
    midsummer_garden_party: "/images/covers/sophies-world.jpg",
    starry_fjord_pier: "/images/covers/sophies-world.jpg",
    default: "/images/covers/sophies-world.jpg"
  },
  'unfuk-yourself': {
    brick_loft_workshop: "/images/covers/unfuk-yourself.jpg",
    rooftop_coffee_terrace: "/images/covers/unfuk-yourself.jpg",
    urban_courtyard_bench: "/images/covers/unfuk-yourself.jpg",
    misty_harbor_pier: "/images/covers/unfuk-yourself.jpg",
    design_studio_desk: "/images/covers/unfuk-yourself.jpg",
    city_sidewalk_dusk: "/images/covers/unfuk-yourself.jpg",
    early_morning_track: "/images/covers/unfuk-yourself.jpg",
    quiet_park_overlook: "/images/covers/unfuk-yourself.jpg",
    sunlit_coastal_bluff: "/images/covers/unfuk-yourself.jpg",
    default: "/images/covers/unfuk-yourself.jpg"
  },
  'rumi': {
    konya_starlit_courtyard: "/images/covers/rumi.jpg",
    persian_rose_garden: "/images/covers/rumi.jpg",
    sufi_whirling_hall: "/images/covers/rumi.jpg",
    moonlit_caravanserai: "/images/covers/rumi.jpg",
    turquoise_mosque_arcade: "/images/covers/rumi.jpg",
    reed_bed_riverbank: "/images/covers/rumi.jpg",
    lanternlit_manuscript_study: "/images/covers/rumi.jpg",
    desert_dawn_horizon: "/images/covers/rumi.jpg",
    default: "/images/covers/rumi.jpg"
  },
  'the-addiction-manifesto': {
    community_basement_circle: "/images/covers/the-addiction-manifesto.jpg",
    rainy_diner_booth: "/images/covers/the-addiction-manifesto.jpg",
    courthouse_hallway_bench: "/images/covers/the-addiction-manifesto.jpg",
    kitchen_table_dusk: "/images/covers/the-addiction-manifesto.jpg",
    veterans_court_lounge: "/images/covers/the-addiction-manifesto.jpg",
    park_picnic_shelter: "/images/covers/the-addiction-manifesto.jpg",
    late_night_porch: "/images/covers/the-addiction-manifesto.jpg",
    pine_ridge_sunrise_road: "/images/covers/the-addiction-manifesto.jpg",
    default: "/images/covers/the-addiction-manifesto.jpg"
  },
  'the-story-of-my-life': {
    ivy_green_garden: "/images/covers/the-story-of-my-life.jpg",
    tuscumbia_well_house: "/images/covers/the-story-of-my-life.jpg",
    southern_orchard_grove: "/images/covers/the-story-of-my-life.jpg",
    perkins_boston_hall: "/images/covers/the-story-of-my-life.jpg",
    cape_cod_seashore: "/images/covers/the-story-of-my-life.jpg",
    alabama_mountain_quarry: "/images/covers/the-story-of-my-life.jpg",
    new_england_snow_lane: "/images/covers/the-story-of-my-life.jpg",
    world_fair_pavilion: "/images/covers/the-story-of-my-life.jpg",
    radcliffe_college_yard: "/images/covers/the-story-of-my-life.jpg",
    lakeside_canoe_dusk: "/images/covers/the-story-of-my-life.jpg",
    default: "/images/covers/the-story-of-my-life.jpg"
  },
  'a-calendar-of-wisdom': {
    yasnaya_winter_study: "/images/covers/a-calendar-of-wisdom.jpg",
    birch_snow_avenue: "/images/covers/a-calendar-of-wisdom.jpg",
    village_carpenter_yard: "/images/covers/a-calendar-of-wisdom.jpg",
    muddy_orchard_path: "/images/covers/a-calendar-of-wisdom.jpg",
    spring_meadow_field: "/images/covers/a-calendar-of-wisdom.jpg",
    veranda_morning_tea: "/images/covers/a-calendar-of-wisdom.jpg",
    linden_garden_bench: "/images/covers/a-calendar-of-wisdom.jpg",
    sunlit_village_schoolhouse: "/images/covers/a-calendar-of-wisdom.jpg",
    autumn_oak_grove: "/images/covers/a-calendar-of-wisdom.jpg",
    candlelit_evening_parlor: "/images/covers/a-calendar-of-wisdom.jpg",
    twilight_frozen_pond: "/images/covers/a-calendar-of-wisdom.jpg",
    yasnaya_hearth_night: "/images/covers/a-calendar-of-wisdom.jpg",
    default: "/images/covers/a-calendar-of-wisdom.jpg"
  },
  'assimilative-memory': {
    victorian_lecture_hall: "/images/covers/assimilative-memory.jpg",
    mahogany_library_study: "/images/covers/assimilative-memory.jpg",
    lamp_lit_reading_desk: "/images/covers/assimilative-memory.jpg",
    portrait_gallery_corridor: "/images/covers/assimilative-memory.jpg",
    chalkboard_arithmetic_room: "/images/covers/assimilative-memory.jpg",
    literary_recitation_parlor: "/images/covers/assimilative-memory.jpg",
    atlas_and_globe_study: "/images/covers/assimilative-memory.jpg",
    polyglot_scholar_cabinet: "/images/covers/assimilative-memory.jpg",
    oak_bookcase_alcove: "/images/covers/assimilative-memory.jpg",
    london_chronicle_archive: "/images/covers/assimilative-memory.jpg",
    default: "/images/covers/assimilative-memory.jpg"
  },
  'the-sound-and-the-fury': {
    compson_pasture_fence: "/images/covers/the-sound-and-the-fury.jpg",
    compson_branch_and_pear_tree: "/images/covers/the-sound-and-the-fury.jpg",
    compson_hearth_and_parlor: "/images/covers/the-sound-and-the-fury.jpg",
    harvard_dormitory_morning: "/images/covers/the-sound-and-the-fury.jpg",
    charles_river_bridge: "/images/covers/the-sound-and-the-fury.jpg",
    mississippi_honeysuckle_twilight: "/images/covers/the-sound-and-the-fury.jpg",
    jefferson_farm_supply_store: "/images/covers/the-sound-and-the-fury.jpg",
    mottson_red_tie_chase: "/images/covers/the-sound-and-the-fury.jpg",
    easter_kitchen_rain: "/images/covers/the-sound-and-the-fury.jpg",
    easter_church_and_square: "/images/covers/the-sound-and-the-fury.jpg",
    default: "/images/covers/the-sound-and-the-fury.jpg"
  },
  'as-i-lay-dying': {
    bundren_porch_and_path: "/images/covers/as-i-lay-dying.jpg",
    addie_sickroom_window: "/images/covers/as-i-lay-dying.jpg",
    rainy_barnyard_lantern: "/images/covers/as-i-lay-dying.jpg",
    red_clay_wagon_road: "/images/covers/as-i-lay-dying.jpg",
    flooded_yoknapatawpha_river: "/images/covers/as-i-lay-dying.jpg",
    schoolhouse_memory_spring: "/images/covers/as-i-lay-dying.jpg",
    armstid_farm_and_buzzards: "/images/covers/as-i-lay-dying.jpg",
    mottson_drugstore_window: "/images/covers/as-i-lay-dying.jpg",
    gillespie_burning_barn: "/images/covers/as-i-lay-dying.jpg",
    jefferson_square_and_train: "/images/covers/as-i-lay-dying.jpg",
    default: "/images/covers/as-i-lay-dying.jpg"
  },
  'jekyll-and-hyde': {
    london_by_street_door: "/images/covers/jekyll-and-hyde.jpg",
    utterson_candlelit_study: "/images/covers/jekyll-and-hyde.jpg",
    jekyll_dining_room: "/images/covers/jekyll-and-hyde.jpg",
    soho_fog_alley: "/images/covers/jekyll-and-hyde.jpg",
    cavendish_square_parlor: "/images/covers/jekyll-and-hyde.jpg",
    jekyll_courtyard_window: "/images/covers/jekyll-and-hyde.jpg",
    jekyll_laboratory_cabinet: "/images/covers/jekyll-and-hyde.jpg",
    default: "/images/covers/jekyll-and-hyde.jpg"
  },
  'the-jungle-book': {
    seeonee_hills: "/images/covers/the-jungle-book.jpg",
    council_rock: "/images/covers/the-jungle-book.jpg",
    cold_lairs: "/images/covers/the-jungle-book.jpg",
    waingunga_ravine: "/images/covers/the-jungle-book.jpg",
    bering_sea_coast: "/images/covers/the-jungle-book.jpg",
    segauli_bungalow_garden: "/images/covers/the-jungle-book.jpg",
    garo_hills_camp: "/images/covers/the-jungle-book.jpg",
    rawalpindi_parade_ground: "/images/covers/the-jungle-book.jpg",
    default: "/images/covers/the-jungle-book.jpg"
  },
  'the-second-jungle-book': {
    peace_rock_river: "/images/covers/the-second-jungle-book.jpg",
    himalayan_shrine: "/images/covers/the-second-jungle-book.jpg",
    khanhiwara_village: "/images/covers/the-second-jungle-book.jpg",
    ford_of_the_ghaut: "/images/covers/the-second-jungle-book.jpg",
    cold_lairs_vault: "/images/covers/the-second-jungle-book.jpg",
    arctic_ice_floes: "/images/covers/the-second-jungle-book.jpg",
    bee_rocks_gorge: "/images/covers/the-second-jungle-book.jpg",
    waingunga_spring_marsh: "/images/covers/the-second-jungle-book.jpg",
    default: "/images/covers/the-second-jungle-book.jpg"
  },
  'captains-courageous': {
    atlantic_liner_deck: "/images/covers/captains-courageous.jpg",
    were_here_schooner: "/images/covers/captains-courageous.jpg",
    grand_banks_fog: "/images/covers/captains-courageous.jpg",
    forecastle_galley: "/images/covers/captains-courageous.jpg",
    virgin_rock_shoals: "/images/covers/captains-courageous.jpg",
    continental_rail_car: "/images/covers/captains-courageous.jpg",
    gloucester_harbor: "/images/covers/captains-courageous.jpg",
    default: "/images/covers/captains-courageous.jpg"
  },
  'kim': {
    lahore_wonder_house: "/images/covers/kim.jpg",
    grand_trunk_road: "/images/covers/kim.jpg",
    military_camp_umballa: "/images/covers/kim.jpg",
    st_xaviers_lucknow: "/images/covers/kim.jpg",
    simla_jewel_shop: "/images/covers/kim.jpg",
    benares_temple_court: "/images/covers/kim.jpg",
    himalayan_mountain_pass: "/images/covers/kim.jpg",
    kulu_courtyard: "/images/covers/kim.jpg",
    default: "/images/covers/kim.jpg"
  },
  'just-so-stories': {
    open_blue_sea: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fopen_blue_sea.jpg",
    howling_desert: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fhowling_desert.jpg",
    high_veldt_savanna: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fhigh_veldt_savanna.jpg",
    limpopo_river_bank: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Flimpopo_river_bank.jpg",
    amazon_river_shade: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Famazon_river_shade.jpg",
    neolithic_river_cave: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fneolithic_river_cave.jpg",
    primeval_ocean_tide: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fprimeval_ocean_tide.jpg",
    solomon_palace_garden: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fsolomon_palace_garden.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fjust-so-stories%2Fneolithic_river_cave.jpg"
  },
  'the-man-who-would-be-king': {
    ajmir_railway_carriage: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Fajmir_railway_carriage.jpg",
    lahore_newspaper_office: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Flahore_newspaper_office.jpg",
    peshawar_caravan_serai: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Fpeshawar_caravan_serai.jpg",
    hindu_kush_pass: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Fhindu_kush_pass.jpg",
    kafiristan_temple_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Fkafiristan_temple_hall.jpg",
    mountain_rope_bridge: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Fmountain_rope_bridge.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-man-who-would-be-king%2Fhindu_kush_pass.jpg"
  },
  'poems-of-rudyard-kipling': {
    barrack_square_dawn: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Fbarrack_square_dawn.jpg",
    frontier_mountain_pass: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Ffrontier_mountain_pass.jpg",
    seven_seas_deck: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Fseven_seas_deck.jpg",
    sussex_downs_horizon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Fsussex_downs_horizon.jpg",
    woodland_ancient_path: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Fwoodland_ancient_path.jpg",
    memorial_twilight_hill: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Fmemorial_twilight_hill.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fpoems-of-rudyard-kipling%2Fsussex_downs_horizon.jpg"
  },
  'streams-in-the-desert': {
    desert_dawn_spring: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fdesert_dawn_spring.jpg",
    wilderness_canyon_stream: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fwilderness_canyon_stream.jpg",
    quiet_oasis_palms: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fquiet_oasis_palms.jpg",
    mountain_pass_rain: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fmountain_pass_rain.jpg",
    evening_starlight_dunes: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fevening_starlight_dunes.jpg",
    valley_lilies_horizon: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fvalley_lilies_horizon.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fstreams-in-the-desert%2Fdesert_dawn_spring.jpg"
  },
  'the-open-society-and-its-enemies': {
    christchurch_wartime_study: "/images/covers/the-open-society-and-its-enemies.jpg",
    ephesus_temple_fire: "/images/covers/the-open-society-and-its-enemies.jpg",
    athens_sunlit_agora: "/images/covers/the-open-society-and-its-enemies.jpg",
    academy_olive_grove: "/images/covers/the-open-society-and-its-enemies.jpg",
    athenian_courtroom_dusk: "/images/covers/the-open-society-and-its-enemies.jpg",
    lyceum_scroll_gallery: "/images/covers/the-open-society-and-its-enemies.jpg",
    berlin_university_hall: "/images/covers/the-open-society-and-its-enemies.jpg",
    british_museum_reading_room: "/images/covers/the-open-society-and-its-enemies.jpg",
    industrial_mill_fog: "/images/covers/the-open-society-and-its-enemies.jpg",
    london_seminar_terrace: "/images/covers/the-open-society-and-its-enemies.jpg",
    default: "/images/covers/the-open-society-and-its-enemies.jpg"
  },
  'knowing-the-score': {
    lords_cricket_pavilion: "/images/covers/knowing-the-score.jpg",
    centre_court_twilight: "/images/covers/knowing-the-score.jpg",
    london_philosophy_seminar: "/images/covers/knowing-the-score.jpg",
    athletics_track_dawn: "/images/covers/knowing-the-score.jpg",
    sports_science_lab: "/images/covers/knowing-the-score.jpg",
    stadium_floodlights_rain: "/images/covers/knowing-the-score.jpg",
    press_box_analytics: "/images/covers/knowing-the-score.jpg",
    clubhouse_hearth_evening: "/images/covers/knowing-the-score.jpg",
    default: "/images/covers/knowing-the-score.jpg"
  },
  'the-archetypes-and-the-collective-unconscious': {
    bollingen_stone_tower: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    kusnacht_lakeside_study: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    eranos_ascona_terrace: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    mirror_pool_twilight: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    primordial_forest_grove: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    eleusinian_sanctuary_dusk: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    fairytale_castle_crossroads: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    painted_mandala_atelier: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    alpine_lake_dawn: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg",
    default: "/images/covers/the-archetypes-and-the-collective-unconscious.jpg"
  },
  'hackers-and-painters': {
    suburban_high_school_hall: "/images/covers/hackers-and-painters.jpg",
    harvard_square_cafe: "/images/covers/hackers-and-painters.jpg",
    florence_painting_atelier: "/images/covers/hackers-and-painters.jpg",
    cambridge_attic_studio: "/images/covers/hackers-and-painters.jpg",
    viaweb_apartment_office: "/images/covers/hackers-and-painters.jpg",
    silicon_valley_conference: "/images/covers/hackers-and-painters.jpg",
    night_server_room: "/images/covers/hackers-and-painters.jpg",
    boston_lecture_hall: "/images/covers/hackers-and-painters.jpg",
    default: "/images/covers/hackers-and-painters.jpg"
  },
  'death-in-venice': {
    grand_hotel_terrace: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdeath-in-venice%2Fgrand_hotel_terrace.jpg",
    lido_beach_sunlit: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdeath-in-venice%2Flido_beach_sunlit.jpg",
    venetian_lagoon_gondola: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdeath-in-venice%2Fvenetian_lagoon_gondola.jpg",
    st_marks_piazza_dusk: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdeath-in-venice%2Fst_marks_piazza_dusk.jpg",
    hotel_balcony_sea: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdeath-in-venice%2Fhotel_balcony_sea.jpg",
    munich_cemetery_chapel: "/images/covers/death-in-venice.jpg",
    munich_writer_study: "/images/covers/death-in-venice.jpg",
    adriatic_steamer_deck: "/images/covers/death-in-venice.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fdeath-in-venice%2Fvenetian_lagoon_gondola.jpg"
  },
  'to-the-lighthouse': {
    ramsay_lawn_sea: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fto-the-lighthouse%2Framsay_lawn_sea.jpg",
    drawing_room_window: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fto-the-lighthouse%2Fdrawing_room_window.jpg",
    candlelit_dining_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fto-the-lighthouse%2Fcandlelit_dining_room.jpg",
    sailing_boat_bay: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fto-the-lighthouse%2Fsailing_boat_bay.jpg",
    empty_house_twilight: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fto-the-lighthouse%2Fempty_house_twilight.jpg",
    rocky_shore_tidepool: "/images/covers/to-the-lighthouse.jpg",
    childrens_nursery_night: "/images/covers/to-the-lighthouse.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fto-the-lighthouse%2Framsay_lawn_sea.jpg"
  },
  'the-waste-land': {
    foggy_london_bridge: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-waste-land%2Ffoggy_london_bridge.jpg",
    gilded_dressing_room: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-waste-land%2Fgilded_dressing_room.jpg",
    arid_red_rock_desert: "/images/covers/the-waste-land.jpg",
    twilight_sea_garden: "/images/covers/the-waste-land.jpg",
    thames_dusk_tavern: "/images/covers/the-waste-land.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-waste-land%2Ffoggy_london_bridge.jpg"
  },
  'the-stranger': {
    algiers_balcony_harbor: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-stranger%2Falgiers_balcony_harbor.jpg",
    algiers_assize_courtroom: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-stranger%2Falgiers_assize_courtroom.jpg",
    condemned_prison_cell: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-stranger%2Fcondemned_prison_cell.jpg",
    marengo_mortuary_road: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-stranger%2Fmarengo_mortuary_road.jpg",
    blinding_mediterranean_beach: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-stranger%2Fblinding_mediterranean_beach.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fthe-stranger%2Falgiers_balcony_harbor.jpg"
  },
  'brave-new-world': {
    london_hatchery_lab: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fbrave-new-world%2Flondon_hatchery_lab.jpg",
    world_state_skyline: "/images/covers/brave-new-world.jpg",
    malpais_pueblo_mesa: "/images/covers/brave-new-world.jpg",
    controller_sanctum_study: "/images/covers/brave-new-world.jpg",
    surrey_lighthouse_hill: "/images/covers/brave-new-world.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fbrave-new-world%2Flondon_hatchery_lab.jpg"
  },
  'my-life-with-the-walter-boys': {
    walter_farmhouse_kitchen: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmy-life-with-the-walter-boys%2Fwalter_farmhouse_kitchen.jpg",
    colorado_ranch_porch: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmy-life-with-the-walter-boys%2Fcolorado_ranch_porch.jpg",
    silver_falls_high_hall: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmy-life-with-the-walter-boys%2Fsilver_falls_high_hall.jpg",
    mountain_meadow_twilight: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmy-life-with-the-walter-boys%2Fmountain_meadow_twilight.jpg",
    ranch_barn_garage: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmy-life-with-the-walter-boys%2Franch_barn_garage.jpg",
    default: "/api/s3/get?key=backgrounds%2Ffallbacks%2Fmy-life-with-the-walter-boys%2Fcolorado_ranch_porch.jpg"
  },
  'the-glass-bead-game': {
    castalia_music_hall: "/images/covers/the-glass-bead-game.jpg",
    castalia_cloister_garden: "/images/covers/the-glass-bead-game.jpg",
    bamboo_grove_hermitage: "/images/covers/the-glass-bead-game.jpg",
    mariafels_monastery_library: "/images/covers/the-glass-bead-game.jpg",
    alpine_lake_belpunt: "/images/covers/the-glass-bead-game.jpg",
    default: "/images/covers/the-glass-bead-game.jpg"
  },
  'demian': {
    sinclair_childhood_home: "/images/covers/demian.jpg",
    latin_school_lane: "/images/covers/demian.jpg",
    boarding_school_tavern: "/images/covers/demian.jpg",
    organ_chapel_hearth: "/images/covers/demian.jpg",
    frau_eva_garden: "/images/covers/demian.jpg",
    wartime_field_hospital: "/images/covers/demian.jpg",
    default: "/images/covers/demian.jpg"
  },
  'the-upanishads': {
    vedic_forest_ashram: "/images/covers/the-upanishads.jpg",
    sacred_ganges_dawn: "/images/covers/the-upanishads.jpg",
    hall_of_yama_twilight: "/images/covers/the-upanishads.jpg",
    himalayan_dawn_sanctuary: "/images/covers/the-upanishads.jpg",
    default: "/images/covers/the-upanishads.jpg"
  },
  'tao-te-ching': {
    misty_mountain_pass: "/images/covers/tao-te-ching.jpg",
    bamboo_courtyard: "/images/covers/tao-te-ching.jpg",
    quiet_river_skiff: "/images/covers/tao-te-ching.jpg",
    pine_cliff_overlook: "/images/covers/tao-te-ching.jpg",
    stone_shrine_lantern: "/images/covers/tao-te-ching.jpg",
    default: "/images/covers/tao-te-ching.jpg"
  },
  'modern-man-in-search-of-a-soul': {
    kusnacht_study: "/images/covers/modern-man-in-search-of-a-soul.jpg",
    lakeside_promenade: "/images/covers/modern-man-in-search-of-a-soul.jpg",
    zurich_lecture_hall: "/images/covers/modern-man-in-search-of-a-soul.jpg",
    bollingen_tower: "/images/covers/modern-man-in-search-of-a-soul.jpg",
    default: "/images/covers/modern-man-in-search-of-a-soul.jpg"
  },
  'the-metamorphosis': {
    gregor_bedroom: "/images/covers/the-metamorphosis.jpg",
    samsa_living_room: "/images/covers/the-metamorphosis.jpg",
    samsa_hallway: "/images/covers/the-metamorphosis.jpg",
    prague_tram_sunlight: "/images/covers/the-metamorphosis.jpg",
    default: "/images/covers/the-metamorphosis.jpg"
  },
  'notes-from-underground': {
    basement_flat: "/images/covers/notes-from-underground.jpg",
    st_petersburg_snow: "/images/covers/notes-from-underground.jpg",
    nevsky_prospect: "/images/covers/notes-from-underground.jpg",
    hotel_de_paris: "/images/covers/notes-from-underground.jpg",
    brothel_chamber: "/images/covers/notes-from-underground.jpg",
    default: "/images/covers/notes-from-underground.jpg"
  },
  'the-fountainhead': {
    granite_cliff: "/images/covers/the-fountainhead.jpg",
    drafting_studio: "/images/covers/the-fountainhead.jpg",
    manhattan_skyline: "/images/covers/the-fountainhead.jpg",
    newsroom_office: "/images/covers/the-fountainhead.jpg",
    courtroom_hall: "/images/covers/the-fountainhead.jpg",
    default: "/images/covers/the-fountainhead.jpg"
  },
  'protestant-ethic-spirit-of-capitalism': {
    heidelberg_study: "/images/covers/protestant-ethic-spirit-of-capitalism.jpg",
    reformation_chapel: "/images/covers/protestant-ethic-spirit-of-capitalism.jpg",
    dutch_counting_house: "/images/covers/protestant-ethic-spirit-of-capitalism.jpg",
    industrial_dusk: "/images/covers/protestant-ethic-spirit-of-capitalism.jpg",
    default: "/images/covers/protestant-ethic-spirit-of-capitalism.jpg"
  },
  'canterbury-tales': {
    tabard_inn_courtyard: "/images/covers/canterbury-tales.jpg",
    canterbury_pilgrim_road: "/images/covers/canterbury-tales.jpg",
    kentish_village_lane: "/images/covers/canterbury-tales.jpg",
    canterbury_cathedral_road: "/images/covers/canterbury-tales.jpg",
    default: "/images/covers/canterbury-tales.jpg"
  },
  'master-and-margarita': {
    patriarchs_ponds: "/images/covers/master-and-margarita.jpg",
    yershalaim_colonnade: "/images/covers/master-and-margarita.jpg",
    variety_theatre: "/images/covers/master-and-margarita.jpg",
    moscow_clinic: "/images/covers/master-and-margarita.jpg",
    satans_ballroom: "/images/covers/master-and-margarita.jpg",
    moscow_rooftop: "/images/covers/master-and-margarita.jpg",
    default: "/images/covers/master-and-margarita.jpg"
  },
  'wind-in-the-willows': {
    river_bank_willows: "/images/covers/wind-in-the-willows.jpg",
    toad_hall_lawn: "/images/covers/wind-in-the-willows.jpg",
    wild_wood_snow: "/images/covers/wind-in-the-willows.jpg",
    badgers_hearth: "/images/covers/wind-in-the-willows.jpg",
    mole_end_cottage: "/images/covers/wind-in-the-willows.jpg",
    open_country_road: "/images/covers/wind-in-the-willows.jpg",
    default: "/images/covers/wind-in-the-willows.jpg"
  },
  'call-of-the-wild': {
    santa_clara_valley: "/images/covers/call-of-the-wild.jpg",
    yukon_snow_trail: "/images/covers/call-of-the-wild.jpg",
    aurora_ridge: "/images/covers/call-of-the-wild.jpg",
    frozen_river_camp: "/images/covers/call-of-the-wild.jpg",
    dawson_saloon_camp: "/images/covers/call-of-the-wild.jpg",
    default: "/images/covers/call-of-the-wild.jpg"
  },
  'northanger-abbey': {
    fullerton_parsonage: "/images/covers/northanger-abbey.jpg",
    bath_pump_room: "/images/covers/northanger-abbey.jpg",
    bath_crescent: "/images/covers/northanger-abbey.jpg",
    northanger_abbey_grounds: "/images/covers/northanger-abbey.jpg",
    default: "/images/covers/northanger-abbey.jpg"
  },
  'anna-karenina': {
    moscow_station: "/images/covers/anna-karenina.jpg",
    petersburg_salon: "/images/covers/anna-karenina.jpg",
    pokrovskoye_estate: "/images/covers/anna-karenina.jpg",
    winter_ballroom: "/images/covers/anna-karenina.jpg",
    country_meadow: "/images/covers/anna-karenina.jpg",
    italian_villa: "/images/covers/anna-karenina.jpg",
    default: "/images/covers/anna-karenina.jpg"
  },
  'david-copperfield': {
    blunderstone_rookery: "/images/covers/david-copperfield.jpg",
    yarmouth_boathouse: "/images/covers/david-copperfield.jpg",
    dover_cliffs: "/images/covers/david-copperfield.jpg",
    canterbury_study: "/images/covers/david-copperfield.jpg",
    london_chambers: "/images/covers/david-copperfield.jpg",
    stormy_coast: "/images/covers/david-copperfield.jpg",
    default: "/images/covers/david-copperfield.jpg"
  },
  'portrait-of-the-artist': {
    clongowes_halls: "/images/covers/portrait-of-the-artist.jpg",
    dublin_hearth: "/images/covers/portrait-of-the-artist.jpg",
    belvedere_chapel: "/images/covers/portrait-of-the-artist.jpg",
    dublin_bay_shore: "/images/covers/portrait-of-the-artist.jpg",
    university_streets: "/images/covers/portrait-of-the-artist.jpg",
    default: "/images/covers/portrait-of-the-artist.jpg"
  },
  'walden': {
    walden_cabin_dawn: "/images/covers/walden.jpg",
    walden_pond_shore: "/images/covers/walden.jpg",
    concord_bean_field: "/images/covers/walden.jpg",
    concord_village_road: "/images/covers/walden.jpg",
    frozen_walden_winter: "/images/covers/walden.jpg",
    spring_thaw_bank: "/images/covers/walden.jpg",
    default: "/images/covers/walden.jpg"
  },
  'beyond-good-and-evil': {
    engadine_alpine_ridge: "/images/covers/beyond-good-and-evil.jpg",
    sils_maria_study: "/images/covers/beyond-good-and-evil.jpg",
    european_lecture_hall: "/images/covers/beyond-good-and-evil.jpg",
    twilight_mountain_pass: "/images/covers/beyond-good-and-evil.jpg",
    high_summit_dawn: "/images/covers/beyond-good-and-evil.jpg",
    default: "/images/covers/beyond-good-and-evil.jpg"
  },
  'midsummer-nights-dream': {
    athens_palace_court: "/images/covers/midsummer-nights-dream.jpg",
    quinces_workshop: "/images/covers/midsummer-nights-dream.jpg",
    moonlit_fairy_wood: "/images/covers/midsummer-nights-dream.jpg",
    titanias_flowery_bower: "/images/covers/midsummer-nights-dream.jpg",
    palace_banquet_hall: "/images/covers/midsummer-nights-dream.jpg",
    default: "/images/covers/midsummer-nights-dream.jpg"
  },
  'othello': {
    venice_canal_night: "/images/covers/othello.jpg",
    venice_senate_chamber: "/images/covers/othello.jpg",
    cyprus_storm_harbor: "/images/covers/othello.jpg",
    cyprus_citadel_hall: "/images/covers/othello.jpg",
    cyprus_citadel_garden: "/images/covers/othello.jpg",
    desdemonas_bedchamber: "/images/covers/othello.jpg",
    default: "/images/covers/othello.jpg"
  },
  'macbeth': {
    blasted_scottish_heath: "/images/covers/macbeth.jpg",
    inverness_stone_castle: "/images/covers/macbeth.jpg",
    forres_banquet_hall: "/images/covers/macbeth.jpg",
    witches_cauldron_cavern: "/images/covers/macbeth.jpg",
    dunsinane_battlements: "/images/covers/macbeth.jpg",
    default: "/images/covers/macbeth.jpg"
  },
  'absalom-absalom': {
    rosa_shuttered_parlor: "/images/covers/absalom-absalom.jpg",
    sutpens_hundred_mansion: "/images/covers/absalom-absalom.jpg",
    jefferson_porch_dusk: "/images/covers/absalom-absalom.jpg",
    harvard_winter_dorm: "/images/covers/absalom-absalom.jpg",
    civil_war_camp_night: "/images/covers/absalom-absalom.jpg",
    default: "/images/covers/absalom-absalom.jpg"
  },
  'les-miserables': {
    digne_bishop_house: "/images/covers/les-miserables.jpg",
    montreuil_sur_mer: "/images/covers/les-miserables.jpg",
    waterloo_battlefield: "/images/covers/les-miserables.jpg",
    montfermeil_inn: "/images/covers/les-miserables.jpg",
    paris_slums_gorbeau: "/images/covers/les-miserables.jpg",
    petit_picpus_convent: "/images/covers/les-miserables.jpg",
    luxembourg_gardens: "/images/covers/les-miserables.jpg",
    rue_plumet_garden: "/images/covers/les-miserables.jpg",
    paris_barricade: "/images/covers/les-miserables.jpg",
    paris_sewers: "/images/covers/les-miserables.jpg",
    paris_parlor: "/images/covers/les-miserables.jpg",
    default: "/images/covers/les-miserables.jpg"
  },
  'the-iliad': {
    achaean_ships_shore: "/images/covers/the-iliad.jpg",
    mount_olympus: "/images/covers/the-iliad.jpg",
    trojan_plain_battle: "/images/covers/the-iliad.jpg",
    walls_of_troy: "/images/covers/the-iliad.jpg",
    achilles_tent: "/images/covers/the-iliad.jpg",
    priam_palace: "/images/covers/the-iliad.jpg",
    river_scamander: "/images/covers/the-iliad.jpg",
    trojan_funeral_pyre: "/images/covers/the-iliad.jpg",
    default: "/images/covers/the-iliad.jpg"
  },
  'frankenstein': {
    arctic_ice_ship: "/images/covers/frankenstein.jpg",
    geneva_lakeside: "/images/covers/frankenstein.jpg",
    ingolstadt_laboratory: "/images/covers/frankenstein.jpg",
    mont_blanc_glacier: "/images/covers/frankenstein.jpg",
    de_lacey_cottage: "/images/covers/frankenstein.jpg",
    orkney_laboratory: "/images/covers/frankenstein.jpg",
    default: "/images/covers/frankenstein.jpg"
  },
  'parable-of-the-talents': {
    acorn_hillside_village: "/images/covers/parable-of-the-talents.jpg",
    crusader_rally_plaza: "/images/covers/parable-of-the-talents.jpg",
    camp_christian_compound: "/images/covers/parable-of-the-talents.jpg",
    coastal_highway_dusk: "/images/covers/parable-of-the-talents.jpg",
    starship_launch_horizon: "/images/covers/parable-of-the-talents.jpg",
    default: "/images/covers/parable-of-the-talents.jpg"
  },
  'complete-fairy-tales-wilde': {
    gilded_city_square: "/images/covers/complete-fairy-tales-wilde.jpg",
    moonlit_rose_garden: "/images/covers/complete-fairy-tales-wilde.jpg",
    blossoming_giant_garden: "/images/covers/complete-fairy-tales-wilde.jpg",
    cottage_flower_garden: "/images/covers/complete-fairy-tales-wilde.jpg",
    royal_palace_fireworks: "/images/covers/complete-fairy-tales-wilde.jpg",
    default: "/images/covers/complete-fairy-tales-wilde.jpg"
  },
  'beloved': {
    bluestone_farmhouse_dusk: "/images/covers/beloved.jpg",
    the_clearing_woods: "/images/covers/beloved.jpg",
    ohio_river_crossing: "/images/covers/beloved.jpg",
    bluestone_winter_kitchen: "/images/covers/beloved.jpg",
    default: "/images/covers/beloved.jpg"
  },
  'dune': {
    caladan_castle_sea: "/images/covers/dune.jpg",
    arrakeen_palace_dusk: "/images/covers/dune.jpg",
    arrakis_deep_desert: "/images/covers/dune.jpg",
    sietch_tabr_cavern: "/images/covers/dune.jpg",
    imperial_throne_arrakeen: "/images/covers/dune.jpg",
    default: "/images/covers/dune.jpg"
  },
  'fahrenheit-451': {
    suburban_ember_street: "/images/covers/fahrenheit-451.jpg",
    parlor_screen_room: "/images/covers/fahrenheit-451.jpg",
    faber_quiet_study: "/images/covers/fahrenheit-451.jpg",
    firehouse_alarm_night: "/images/covers/fahrenheit-451.jpg",
    moonlit_river_woods: "/images/covers/fahrenheit-451.jpg",
    default: "/images/covers/fahrenheit-451.jpg"
  },
  'one-hundred-years-of-solitude': {
    macondo_courtyard_tree: "/images/covers/one-hundred-years-of-solitude.jpg",
    macondo_war_plaza: "/images/covers/one-hundred-years-of-solitude.jpg",
    macondo_rain_station: "/images/covers/one-hundred-years-of-solitude.jpg",
    melquiades_parchment_room: "/images/covers/one-hundred-years-of-solitude.jpg",
    default: "/images/covers/one-hundred-years-of-solitude.jpg"
  },
  'slaughterhouse-five': {
    dresden_snow_spires: "/images/covers/slaughterhouse-five.jpg",
    belgian_winter_forest: "/images/covers/slaughterhouse-five.jpg",
    tralfamadore_star_dome: "/images/covers/slaughterhouse-five.jpg",
    ilium_suburban_den: "/images/covers/slaughterhouse-five.jpg",
    default: "/images/covers/slaughterhouse-five.jpg"
  },
  'the-grasshopper': {
    arcadian_sundial_meadow: "/images/covers/the-grasshopper.jpg",
    utopian_marble_colonnade: "/images/covers/the-grasshopper.jpg",
    default: "/images/covers/the-grasshopper.jpg"
  },
  'old-man-and-the-sea': {
    cojimar_harbor_dusk: "/images/covers/old-man-and-the-sea.jpg",
    gulf_stream_sunrise: "/images/covers/old-man-and-the-sea.jpg",
    gulf_stream_night_sharks: "/images/covers/old-man-and-the-sea.jpg",
    default: "/images/covers/old-man-and-the-sea.jpg"
  },
  'death-of-ivan-ilyich': {
    st_petersburg_parlor: "/images/covers/death-of-ivan-ilyich.jpg",
    law_courts_hall: "/images/covers/death-of-ivan-ilyich.jpg",
    doctors_consulting_room: "/images/covers/death-of-ivan-ilyich.jpg",
    ivan_sickroom_twilight: "/images/covers/death-of-ivan-ilyich.jpg",
    ivan_sickroom_dawn: "/images/covers/death-of-ivan-ilyich.jpg",
    default: "/images/covers/death-of-ivan-ilyich.jpg"
  },
  'picture-of-dorian-gray': {
    basil_rose_studio: "/images/covers/picture-of-dorian-gray.jpg",
    mayfair_drawing_room: "/images/covers/picture-of-dorian-gray.jpg",
    east_end_theatre: "/images/covers/picture-of-dorian-gray.jpg",
    dorian_attic_portrait: "/images/covers/picture-of-dorian-gray.jpg",
    london_opium_dock: "/images/covers/picture-of-dorian-gray.jpg",
    selby_royal_estate: "/images/covers/picture-of-dorian-gray.jpg",
    default: "/images/covers/picture-of-dorian-gray.jpg"
  },
  'time-machine': {
    richmond_victorian_study: "/images/covers/time-machine.jpg",
    white_sphinx_garden: "/images/covers/time-machine.jpg",
    morlock_underworld_shaft: "/images/covers/time-machine.jpg",
    palace_green_porcelain: "/images/covers/time-machine.jpg",
    dying_earth_beach: "/images/covers/time-machine.jpg",
    default: "/images/covers/time-machine.jpg"
  },
  'we-zamyatin': {
    one_state_glass_city: "/images/covers/we-zamyatin.jpg",
    green_wall_horizon: "/images/covers/we-zamyatin.jpg",
    ancient_house_museum: "/images/covers/we-zamyatin.jpg",
    integral_launch_dock: "/images/covers/we-zamyatin.jpg",
    well_doer_chamber: "/images/covers/we-zamyatin.jpg",
    default: "/images/covers/we-zamyatin.jpg"
  },
  'symposium-plato': {
    athenian_banquet_hall: "/images/covers/symposium-plato.jpg",
    athenian_starry_colonnade: "/images/covers/symposium-plato.jpg",
    athenian_dawn_courtyard: "/images/covers/symposium-plato.jpg",
    default: "/images/covers/symposium-plato.jpg"
  },
  'consciousness-explained': {
    empty_cartesian_theater: "/images/covers/consciousness-explained.jpg",
    neural_constellation_space: "/images/covers/consciousness-explained.jpg",
    cognitive_seminar_hall: "/images/covers/consciousness-explained.jpg",
    default: "/images/covers/consciousness-explained.jpg"
  },
  'villette': {
    bretton_english_parlor: "/images/covers/villette.jpg",
    london_docks_packet: "/images/covers/villette.jpg",
    rue_fossette_courtyard: "/images/covers/villette.jpg",
    villette_cathedral_dusk: "/images/covers/villette.jpg",
    la_terrasse_parlor: "/images/covers/villette.jpg",
    villette_gallery_concert: "/images/covers/villette.jpg",
    villette_park_midnight: "/images/covers/villette.jpg",
    faubourg_clotilde_school: "/images/covers/villette.jpg",
    default: "/images/covers/villette.jpg"
  },
  'through-the-looking-glass': {
    looking_glass_parlor: "/images/covers/through-the-looking-glass.jpg",
    chessboard_meadow: "/images/covers/through-the-looking-glass.jpg",
    tweedle_woodland: "/images/covers/through-the-looking-glass.jpg",
    humpty_high_wall: "/images/covers/through-the-looking-glass.jpg",
    queen_alice_banquet: "/images/covers/through-the-looking-glass.jpg",
    default: "/images/covers/through-the-looking-glass.jpg"
  },
  'celestine-prophecy': {
    rainy_bistro: "/images/covers/celestine-prophecy.jpg",
    lima_plaza: "/images/covers/celestine-prophecy.jpg",
    andean_ridge: "/images/covers/celestine-prophecy.jpg",
    viciente_lodge: "/images/covers/celestine-prophecy.jpg",
    cloud_forest_trail: "/images/covers/celestine-prophecy.jpg",
    stone_sanctuary: "/images/covers/celestine-prophecy.jpg",
    mountain_inn: "/images/covers/celestine-prophecy.jpg",
    celestine_ruins: "/images/covers/celestine-prophecy.jpg",
    default: "/images/covers/celestine-prophecy.jpg"
  },
  'middlemarch': {
    tipton_grange: "/images/covers/middlemarch.jpg",
    lowick_manor: "/images/covers/middlemarch.jpg",
    middlemarch_parlor: "/images/covers/middlemarch.jpg",
    roman_gallery: "/images/covers/middlemarch.jpg",
    stone_court: "/images/covers/middlemarch.jpg",
    warwickshire_lane: "/images/covers/middlemarch.jpg",
    default: "/images/covers/middlemarch.jpg"
  },
  'the-aeneid': {
    tyrrhenian_storm: "/images/covers/the-aeneid.jpg",
    burning_troy: "/images/covers/the-aeneid.jpg",
    carthage_palace: "/images/covers/the-aeneid.jpg",
    elysian_underworld: "/images/covers/the-aeneid.jpg",
    latian_coast: "/images/covers/the-aeneid.jpg",
    tiber_battlefield: "/images/covers/the-aeneid.jpg",
    default: "/images/covers/the-aeneid.jpg"
  },
  'one-thousand-and-one-nights': {
    baghdad_palace: "/images/covers/one-thousand-and-one-nights.jpg",
    moonlit_bazaar: "/images/covers/one-thousand-and-one-nights.jpg",
    sindbad_sea: "/images/covers/one-thousand-and-one-nights.jpg",
    treasure_cavern: "/images/covers/one-thousand-and-one-nights.jpg",
    desert_caravan: "/images/covers/one-thousand-and-one-nights.jpg",
    enchanted_garden: "/images/covers/one-thousand-and-one-nights.jpg",
    default: "/images/covers/one-thousand-and-one-nights.jpg"
  },
  'heart-of-darkness': {
    thames_estuary: "/images/covers/heart-of-darkness.jpg",
    outer_station: "/images/covers/heart-of-darkness.jpg",
    central_station: "/images/covers/heart-of-darkness.jpg",
    congo_river_mist: "/images/covers/heart-of-darkness.jpg",
    inner_station_dusk: "/images/covers/heart-of-darkness.jpg",
    default: "/images/covers/heart-of-darkness.jpg"
  },
  'their-eyes-were-watching-god': {
    eatonville_porch_dusk: "/images/covers/their-eyes-were-watching-god.jpg",
    pear_tree_orchard: "/images/covers/their-eyes-were-watching-god.jpg",
    killicks_farmhouse: "/images/covers/their-eyes-were-watching-god.jpg",
    starks_general_store: "/images/covers/their-eyes-were-watching-god.jpg",
    everglades_muck_cabin: "/images/covers/their-eyes-were-watching-god.jpg",
    okeechobee_hurricane: "/images/covers/their-eyes-were-watching-god.jpg",
    palm_beach_courtroom: "/images/covers/their-eyes-were-watching-god.jpg",
    default: "/images/covers/their-eyes-were-watching-god.jpg"
  },
  'origins-of-totalitarianism': {
    manhattan_exile_study: "/images/covers/origins-of-totalitarianism.jpg",
    paris_dreyfus_boulevard: "/images/covers/origins-of-totalitarianism.jpg",
    colonial_harbor_ledger: "/images/covers/origins-of-totalitarianism.jpg",
    interwar_border_station: "/images/covers/origins-of-totalitarianism.jpg",
    mass_rally_square: "/images/covers/origins-of-totalitarianism.jpg",
    secret_police_archive: "/images/covers/origins-of-totalitarianism.jpg",
    civic_seminar_room: "/images/covers/origins-of-totalitarianism.jpg",
    default: "/images/covers/origins-of-totalitarianism.jpg"
  },
  'structure-of-scientific-revolutions': {
    harvard_aristotle_study: "/images/covers/structure-of-scientific-revolutions.jpg",
    berkeley_seminar_hall: "/images/covers/structure-of-scientific-revolutions.jpg",
    renaissance_observatory: "/images/covers/structure-of-scientific-revolutions.jpg",
    paris_chemistry_lab: "/images/covers/structure-of-scientific-revolutions.jpg",
    stanford_think_tank: "/images/covers/structure-of-scientific-revolutions.jpg",
    quantum_chalkboard_room: "/images/covers/structure-of-scientific-revolutions.jpg",
    default: "/images/covers/structure-of-scientific-revolutions.jpg"
  },
  'mans-search-for-meaning': {
    vienna_study_manuscript: "/images/covers/mans-search-for-meaning.jpg",
    winter_railway_platform: "/images/covers/mans-search-for-meaning.jpg",
    frost_barracks_dawn: "/images/covers/mans-search-for-meaning.jpg",
    bavarian_sunset_trench: "/images/covers/mans-search-for-meaning.jpg",
    typhus_infirmary_hut: "/images/covers/mans-search-for-meaning.jpg",
    spring_meadow_liberation: "/images/covers/mans-search-for-meaning.jpg",
    vienna_clinic_salon: "/images/covers/mans-search-for-meaning.jpg",
    default: "/images/covers/mans-search-for-meaning.jpg"
  },
  'the-hobbit': {
    bag_end_hearth: "/images/covers/the-hobbit.jpg",
    rivendell_valley: "/images/covers/the-hobbit.jpg",
    misty_mountain_cavern: "/images/covers/the-hobbit.jpg",
    mirkwood_canopy: "/images/covers/the-hobbit.jpg",
    lonely_mountain_hoard: "/images/covers/the-hobbit.jpg",
    dale_battlefield: "/images/covers/the-hobbit.jpg",
    default: "/images/covers/the-hobbit.jpg"
  },
  'night-elie-wiesel': {
    sighet_study_dusk: "/images/covers/night-elie-wiesel.jpg",
    ghetto_courtyard: "/images/covers/night-elie-wiesel.jpg",
    birkenau_night_sky: "/images/covers/night-elie-wiesel.jpg",
    buna_factory_yard: "/images/covers/night-elie-wiesel.jpg",
    winter_march_road: "/images/covers/night-elie-wiesel.jpg",
    buchenwald_dawn: "/images/covers/night-elie-wiesel.jpg",
    default: "/images/covers/night-elie-wiesel.jpg"
  },
  'invisible-cities': {
    khan_marble_garden: "/images/covers/invisible-cities.jpg",
    venetian_mirror_canal: "/images/covers/invisible-cities.jpg",
    suspended_spiderweb_city: "/images/covers/invisible-cities.jpg",
    trading_bazaar_dusk: "/images/covers/invisible-cities.jpg",
    chessboard_pavilion: "/images/covers/invisible-cities.jpg",
    atlas_star_terrace: "/images/covers/invisible-cities.jpg",
    default: "/images/covers/invisible-cities.jpg"
  },
  'left-hand-of-darkness': {
    erhenrang_keystone_parade: "/images/covers/left-hand-of-darkness.jpg",
    karhide_palace_hearth: "/images/covers/left-hand-of-darkness.jpg",
    fastness_of_otherhord: "/images/covers/left-hand-of-darkness.jpg",
    mishnory_council_hall: "/images/covers/left-hand-of-darkness.jpg",
    pulefen_winter_farm: "/images/covers/left-hand-of-darkness.jpg",
    gobrin_ice_sheet: "/images/covers/left-hand-of-darkness.jpg",
    sassinoth_hearth_twilight: "/images/covers/left-hand-of-darkness.jpg",
    default: "/images/covers/left-hand-of-darkness.jpg"
  },
  'myth-of-sisyphus': {
    algiers_terrace_dawn: "/images/covers/myth-of-sisyphus.jpg",
    paris_cafe_dusk: "/images/covers/myth-of-sisyphus.jpg",
    gray_commuter_street: "/images/covers/myth-of-sisyphus.jpg",
    candlelit_theater_stage: "/images/covers/myth-of-sisyphus.jpg",
    prague_labyrinth_study: "/images/covers/myth-of-sisyphus.jpg",
    aegean_mountain_summit: "/images/covers/myth-of-sisyphus.jpg",
    default: "/images/covers/myth-of-sisyphus.jpg"
  },
  'thinking-fast-and-slow': {
    airfield_overlook: "/images/covers/thinking-fast-and-slow.jpg",
    boardroom: "/images/covers/thinking-fast-and-slow.jpg",
    campus_courtyard: "/images/covers/thinking-fast-and-slow.jpg",
    evening_terrace: "/images/covers/thinking-fast-and-slow.jpg",
    hospital_corridor: "/images/covers/thinking-fast-and-slow.jpg",
    lecture_hall: "/images/covers/thinking-fast-and-slow.jpg",
    psychology_lab: "/images/covers/thinking-fast-and-slow.jpg",
    seminar_room: "/images/covers/thinking-fast-and-slow.jpg",
    default: "/images/covers/thinking-fast-and-slow.jpg"
  },
  'the-selfish-gene': {
    coastal_meadow: "/images/covers/the-selfish-gene.jpg",
    laboratory_study: "/images/covers/the-selfish-gene.jpg",
    lecture_hall: "/images/covers/the-selfish-gene.jpg",
    oxford_library: "/images/covers/the-selfish-gene.jpg",
    oxford_quad: "/images/covers/the-selfish-gene.jpg",
    primeval_ocean: "/images/covers/the-selfish-gene.jpg",
    default: "/images/covers/the-selfish-gene.jpg"
  },
  'crying-of-lot-49': {
    aerospace_plant: "/images/covers/crying-of-lot-49.jpg",
    auction_room: "/images/covers/crying-of-lot-49.jpg",
    california_suburb: "/images/covers/crying-of-lot-49.jpg",
    railroad_tracks: "/images/covers/crying-of-lot-49.jpg",
    san_francisco_night: "/images/covers/crying-of-lot-49.jpg",
    san_narciso_motel: "/images/covers/crying-of-lot-49.jpg",
    scholar_study: "/images/covers/crying-of-lot-49.jpg",
    stage_theater: "/images/covers/crying-of-lot-49.jpg",
    default: "/images/covers/crying-of-lot-49.jpg"
  },
  'white-noise': {
    dim_motel: "/images/covers/white-noise.jpg",
    evacuation_camp: "/images/covers/white-noise.jpg",
    suburban_bedroom: "/images/covers/white-noise.jpg",
    suburban_kitchen: "/images/covers/white-noise.jpg",
    supermarket_aisle: "/images/covers/white-noise.jpg",
    toxic_sky: "/images/covers/white-noise.jpg",
    default: "/images/covers/white-noise.jpg"
  },
  'logic-of-scientific-discovery': {
    observatory_dome: "/images/covers/logic-of-scientific-discovery.jpg",
    physics_laboratory: "/images/covers/logic-of-scientific-discovery.jpg",
    university_seminar: "/images/covers/logic-of-scientific-discovery.jpg",
    vienna_coffeehouse: "/images/covers/logic-of-scientific-discovery.jpg",
    vienna_evening: "/images/covers/logic-of-scientific-discovery.jpg",
    default: "/images/covers/logic-of-scientific-discovery.jpg"
  },
  'homage-to-catalonia': {
    aragon_trenches: "/images/covers/homage-to-catalonia.jpg",
    barcelona_barracks: "/images/covers/homage-to-catalonia.jpg",
    barcelona_night_alley: "/images/covers/homage-to-catalonia.jpg",
    barcelona_ramblas: "/images/covers/homage-to-catalonia.jpg",
    barcelona_rooftop: "/images/covers/homage-to-catalonia.jpg",
    english_countryside: "/images/covers/homage-to-catalonia.jpg",
    huesca_ridge: "/images/covers/homage-to-catalonia.jpg",
    default: "/images/covers/homage-to-catalonia.jpg"
  },
  'wizard-of-earthsea': {
    gont_mountain: "/images/covers/wizard-of-earthsea.jpg",
    open_sea_twilight: "/images/covers/wizard-of-earthsea.jpg",
    osskil_citadel: "/images/covers/wizard-of-earthsea.jpg",
    roke_harbor: "/images/covers/wizard-of-earthsea.jpg",
    roke_knoll: "/images/covers/wizard-of-earthsea.jpg",
    shadow_sea_sand: "/images/covers/wizard-of-earthsea.jpg",
    default: "/images/covers/wizard-of-earthsea.jpg"
  },
  'do-androids-dream-of-electric-sheep': {
    abandoned_apartment: "/images/covers/do-androids-dream-of-electric-sheep.jpg",
    art_museum: "/images/covers/do-androids-dream-of-electric-sheep.jpg",
    oregon_desert: "/images/covers/do-androids-dream-of-electric-sheep.jpg",
    rooftop_pasture: "/images/covers/do-androids-dream-of-electric-sheep.jpg",
    rosen_headquarters: "/images/covers/do-androids-dream-of-electric-sheep.jpg",
    default: "/images/covers/do-androids-dream-of-electric-sheep.jpg"
  },
  'memories-dreams-reflections': {
    bollingen_tower: "/images/covers/memories-dreams-reflections.jpg",
    kusnacht_study: "/images/covers/memories-dreams-reflections.jpg",
    new_mexico_mesa: "/images/covers/memories-dreams-reflections.jpg",
    vienna_study: "/images/covers/memories-dreams-reflections.jpg",
    zurich_clinic: "/images/covers/memories-dreams-reflections.jpg",
    default: "/images/covers/memories-dreams-reflections.jpg"
  },
  'the-silmarillion': {
    angband_throne: "/images/covers/the-silmarillion.jpg",
    beleriand_ruins: "/images/covers/the-silmarillion.jpg",
    doriath_forest: "/images/covers/the-silmarillion.jpg",
    starlit_sea: "/images/covers/the-silmarillion.jpg",
    timeless_halls: "/images/covers/the-silmarillion.jpg",
    valinor_trees: "/images/covers/the-silmarillion.jpg",
    default: "/images/covers/the-silmarillion.jpg"
  },
  'man-and-his-symbols': {
    art_atelier: "/images/covers/man-and-his-symbols.jpg",
    lakeside_garden: "/images/covers/man-and-his-symbols.jpg",
    myth_library: "/images/covers/man-and-his-symbols.jpg",
    zurich_study: "/images/covers/man-and-his-symbols.jpg",
    default: "/images/covers/man-and-his-symbols.jpg"
  },
  'poverty-of-historicism': {
    city_planning_hall: "/images/covers/poverty-of-historicism.jpg",
    london_library: "/images/covers/poverty-of-historicism.jpg",
    london_seminar: "/images/covers/poverty-of-historicism.jpg",
    thames_dusk: "/images/covers/poverty-of-historicism.jpg",
    default: "/images/covers/poverty-of-historicism.jpg"
  },
  'power-of-myth': {
    museum_hall: "/images/covers/power-of-myth.jpg",
    ranch_library: "/images/covers/power-of-myth.jpg",
    starlit_amphitheater: "/images/covers/power-of-myth.jpg",
    default: "/images/covers/power-of-myth.jpg"
  },
  'restaurant-at-end-of-universe': {
    milliways_dome: "/images/covers/restaurant-at-end-of-universe.jpg",
    prehistoric_meadow: "/images/covers/restaurant-at-end-of-universe.jpg",
    rainy_shack: "/images/covers/restaurant-at-end-of-universe.jpg",
    starship_bridge: "/images/covers/restaurant-at-end-of-universe.jpg",
    vortex_chamber: "/images/covers/restaurant-at-end-of-universe.jpg",
    default: "/images/covers/restaurant-at-end-of-universe.jpg"
  },
  'flow-psychology-of-optimal-experience': {
    alpine_cliff: "/images/covers/flow-psychology-of-optimal-experience.jpg",
    artisan_workshop: "/images/covers/flow-psychology-of-optimal-experience.jpg",
    chicago_seminar: "/images/covers/flow-psychology-of-optimal-experience.jpg",
    lakeshore_dawn: "/images/covers/flow-psychology-of-optimal-experience.jpg",
    default: "/images/covers/flow-psychology-of-optimal-experience.jpg"
  },
  'origins-and-history-of-consciousness': {
    ancient_cosmos_hall: "/images/covers/origins-and-history-of-consciousness.jpg",
    eranos_lecture_terrace: "/images/covers/origins-and-history-of-consciousness.jpg",
    mediterranean_balcony_dusk: "/images/covers/origins-and-history-of-consciousness.jpg",
    sacred_grove_sanctuary: "/images/covers/origins-and-history-of-consciousness.jpg",
    tel_aviv_study: "/images/covers/origins-and-history-of-consciousness.jpg",
    temple_colonade_dawn: "/images/covers/origins-and-history-of-consciousness.jpg",
    torchlit_cavern_threshold: "/images/covers/origins-and-history-of-consciousness.jpg",
    zurich_lakeside_veranda: "/images/covers/origins-and-history-of-consciousness.jpg",
    default: "/images/covers/origins-and-history-of-consciousness.jpg"
  },
  'the-body-keeps-the-score': {
    boston_clinic_courtyard: "/images/covers/the-body-keeps-the-score.jpg",
    boston_va_office: "/images/covers/the-body-keeps-the-score.jpg",
    child_family_center: "/images/covers/the-body-keeps-the-score.jpg",
    community_theater_stage: "/images/covers/the-body-keeps-the-score.jpg",
    neuroimaging_control_room: "/images/covers/the-body-keeps-the-score.jpg",
    research_seminar_room: "/images/covers/the-body-keeps-the-score.jpg",
    sunlit_movement_studio: "/images/covers/the-body-keeps-the-score.jpg",
    therapy_sanctuary_room: "/images/covers/the-body-keeps-the-score.jpg",
    default: "/images/covers/the-body-keeps-the-score.jpg"
  },
  'finite-and-infinite-games': {
    courtyard_botanical_garden: "/images/covers/finite-and-infinite-games.jpg",
    hudson_river_promenade: "/images/covers/finite-and-infinite-games.jpg",
    library_reading_gallery: "/images/covers/finite-and-infinite-games.jpg",
    off_broadway_stage: "/images/covers/finite-and-infinite-games.jpg",
    village_coffeehouse: "/images/covers/finite-and-infinite-games.jpg",
    village_seminar_loft: "/images/covers/finite-and-infinite-games.jpg",
    washington_square_dusk: "/images/covers/finite-and-infinite-games.jpg",
    default: "/images/covers/finite-and-infinite-games.jpg"
  },
  'soul-of-a-new-machine': {
    architecture_whiteboard_room: "/images/covers/soul-of-a-new-machine.jpg",
    cubicle_farm_late: "/images/covers/soul-of-a-new-machine.jpg",
    diner_midnight_booth: "/images/covers/soul-of-a-new-machine.jpg",
    new_england_harbor_dusk: "/images/covers/soul-of-a-new-machine.jpg",
    product_launch_auditorium: "/images/covers/soul-of-a-new-machine.jpg",
    prototype_cage_lab: "/images/covers/soul-of-a-new-machine.jpg",
    westborough_basement_lab: "/images/covers/soul-of-a-new-machine.jpg",
    westborough_corridor_night: "/images/covers/soul-of-a-new-machine.jpg",
    default: "/images/covers/soul-of-a-new-machine.jpg"
  },
  'loves-executioner': {
    evening_study_veranda: "/images/covers/loves-executioner.jpg",
    palo_alto_garden_office: "/images/covers/loves-executioner.jpg",
    stanford_quad_courtyard: "/images/covers/loves-executioner.jpg",
    default: "/images/covers/loves-executioner.jpg"
  },
  'the-power-of-now': {
    cedar_tea_room: "/images/covers/the-power-of-now.jpg",
    coastal_overlook_mist: "/images/covers/the-power-of-now.jpg",
    forest_moss_trail: "/images/covers/the-power-of-now.jpg",
    harbor_boardwalk_afternoon: "/images/covers/the-power-of-now.jpg",
    willow_lake_bench: "/images/covers/the-power-of-now.jpg",
    default: "/images/covers/the-power-of-now.jpg"
  },
  'in-the-realm-of-hungry-ghosts': {
    community_lecture_hall: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    neuroscience_study_office: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    portland_clinic_evening: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    rainy_hastings_street: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    recovery_garden_courtyard: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    vancouver_civic_plaza: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    vancouver_harbor_dusk: "/images/covers/in-the-realm-of-hungry-ghosts.jpg",
    default: "/images/covers/in-the-realm-of-hungry-ghosts.jpg"
  },
  'atomic-habits': {
    city_river_running_path: "/images/covers/atomic-habits.jpg",
    columbus_design_studio: "/images/covers/atomic-habits.jpg",
    community_bookshop_lounge: "/images/covers/atomic-habits.jpg",
    neighborhood_coffee_roastery: "/images/covers/atomic-habits.jpg",
    sunlit_apartment_desk: "/images/covers/atomic-habits.jpg",
    default: "/images/covers/atomic-habits.jpg"
  },
  'crucial-conversations': {
    city_bridge_walkway: "/images/covers/crucial-conversations.jpg",
    glass_conference_dusk: "/images/covers/crucial-conversations.jpg",
    hospital_corridor_morning: "/images/covers/crucial-conversations.jpg",
    warm_kitchen_evening: "/images/covers/crucial-conversations.jpg",
    default: "/images/covers/crucial-conversations.jpg"
  },
  'mansfield-park': {
    default: "/images/covers/mansfield-park.jpg"
  },
  'a-tale-of-two-cities': {
    default: "/images/covers/a-tale-of-two-cities.jpg"
  },
  'persuasion': {
    default: "/images/covers/persuasion.jpg"
  },
  'gravity-rainbow': {
    default: "/images/covers/gravity-rainbow.jpg"
  },
  'atlas-shrugged': {
    default: "/images/covers/atlas-shrugged.jpg"
  },
  'thus-spoke-zarathustra': {
    default: "/images/covers/thus-spoke-zarathustra.jpg"
  },
  'essays-montaigne': {
    chateau_tower_library: "/images/covers/essays-montaigne.jpg",
    perigord_vineyard_terrace: "/images/covers/essays-montaigne.jpg",
    bordeaux_courtyard: "/images/covers/essays-montaigne.jpg",
    french_country_road: "/images/covers/essays-montaigne.jpg",
    candlelit_study_hearth: "/images/covers/essays-montaigne.jpg",
    default: "/images/covers/essays-montaigne.jpg"
  },
  'confessions-augustine': {
    thagaste_courtyard: "/images/covers/confessions-augustine.jpg",
    carthage_forum: "/images/covers/confessions-augustine.jpg",
    milan_basilica: "/images/covers/confessions-augustine.jpg",
    milan_garden_fig: "/images/covers/confessions-augustine.jpg",
    ostia_window_harbor: "/images/covers/confessions-augustine.jpg",
    hippo_study_dawn: "/images/covers/confessions-augustine.jpg",
    default: "/images/covers/confessions-augustine.jpg"
  },
  'wealth-of-nations': {
    scottish_harbor_quay: "/images/covers/wealth-of-nations.jpg",
    pin_manufactory_floor: "/images/covers/wealth-of-nations.jpg",
    edinburgh_study_desk: "/images/covers/wealth-of-nations.jpg",
    country_market_square: "/images/covers/wealth-of-nations.jpg",
    london_exchange_hall: "/images/covers/wealth-of-nations.jpg",
    default: "/images/covers/wealth-of-nations.jpg"
  },
  'book-of-psalms': {
    judean_pastures_dawn: "/images/covers/book-of-psalms.jpg",
    jerusalem_temple_courtyard: "/images/covers/book-of-psalms.jpg",
    wilderness_refuge_crags: "/images/covers/book-of-psalms.jpg",
    zion_pilgrim_road: "/images/covers/book-of-psalms.jpg",
    rivers_of_babylon_dusk: "/images/covers/book-of-psalms.jpg",
    default: "/images/covers/book-of-psalms.jpg"
  },
  'scarlet-letter': {
    boston_marketplace_scaffold: "/images/covers/scarlet-letter.jpg",
    hester_seaside_cottage: "/images/covers/scarlet-letter.jpg",
    governor_hall_garden: "/images/covers/scarlet-letter.jpg",
    dimmesdale_study: "/images/covers/scarlet-letter.jpg",
    new_england_forest_brook: "/images/covers/scarlet-letter.jpg",
    harbor_election_day: "/images/covers/scarlet-letter.jpg",
    default: "/images/covers/scarlet-letter.jpg"
  },
  'the-prince': {
    florence_balcony_sunset: "/images/covers/the-prince.jpg",
    san_casciano_study: "/images/covers/the-prince.jpg",
    medici_council_chamber: "/images/covers/the-prince.jpg",
    tuscan_fortress_ramparts: "/images/covers/the-prince.jpg",
    italian_campaign_tent: "/images/covers/the-prince.jpg",
    default: "/images/covers/the-prince.jpg"
  },
  'leviathan': {
    english_civil_war_hills: "/images/covers/leviathan.jpg",
    paris_exile_study: "/images/covers/leviathan.jpg",
    commonwealth_assembly_hall: "/images/covers/leviathan.jpg",
    london_harbor_peace: "/images/covers/leviathan.jpg",
    cathedral_cloister_dusk: "/images/covers/leviathan.jpg",
    default: "/images/covers/leviathan.jpg"
  },
  'demons-dostoevsky': {
    skvoreshniki_drawing_room: "/images/covers/demons-dostoevsky.jpg",
    provincial_rain_bridge: "/images/covers/demons-dostoevsky.jpg",
    kirillov_candlelit_room: "/images/covers/demons-dostoevsky.jpg",
    governor_fete_hall: "/images/covers/demons-dostoevsky.jpg",
    burning_town_horizon: "/images/covers/demons-dostoevsky.jpg",
    country_road_autumn: "/images/covers/demons-dostoevsky.jpg",
    default: "/images/covers/demons-dostoevsky.jpg"
  },
  'democracy-in-america': {
    new_england_town_meeting: "/images/covers/democracy-in-america.jpg",
    ohio_river_steamboat: "/images/covers/democracy-in-america.jpg",
    courthouse_jury_chamber: "/images/covers/democracy-in-america.jpg",
    boston_newspaper_office: "/images/covers/democracy-in-america.jpg",
    american_frontier_clearing: "/images/covers/democracy-in-america.jpg",
    default: "/images/covers/democracy-in-america.jpg"
  },
  'fathers-and-sons': {
    maryino_birch_avenue: "/images/covers/fathers-and-sons.jpg",
    kirsanov_drawing_room: "/images/covers/fathers-and-sons.jpg",
    nikolskoye_manor_garden: "/images/covers/fathers-and-sons.jpg",
    provincial_ballroom: "/images/covers/fathers-and-sons.jpg",
    bazarov_parents_cottage: "/images/covers/fathers-and-sons.jpg",
    village_churchyard_dusk: "/images/covers/fathers-and-sons.jpg",
    default: "/images/covers/fathers-and-sons.jpg"
  },
  'on-liberty': {
    victorian_library_portico: "/images/covers/on-liberty.jpg",
    london_debating_hall: "/images/covers/on-liberty.jpg",
    blackheath_garden_study: "/images/covers/on-liberty.jpg",
    westminster_evening_street: "/images/covers/on-liberty.jpg",
    english_country_walk: "/images/covers/on-liberty.jpg",
    default: "/images/covers/on-liberty.jpg"
  },
  'art-of-war': {
    misty_mountain_ridge: "/images/covers/art-of-war.jpg",
    wu_war_council_pavilion: "/images/covers/art-of-war.jpg",
    bamboo_valley_camp: "/images/covers/art-of-war.jpg",
    river_crossing_dawn: "/images/covers/art-of-war.jpg",
    watchtower_night_beacons: "/images/covers/art-of-war.jpg",
    default: "/images/covers/art-of-war.jpg"
  },
  'count-of-monte-cristo': {
    marseilles_harbor_quay: "/images/covers/count-of-monte-cristo.jpg",
    chateau_dif_dungeon: "/images/covers/count-of-monte-cristo.jpg",
    isle_of_monte_cristo: "/images/covers/count-of-monte-cristo.jpg",
    roman_carnival_colonnade: "/images/covers/count-of-monte-cristo.jpg",
    paris_champs_elysees_salon: "/images/covers/count-of-monte-cristo.jpg",
    auteuil_moonlit_garden: "/images/covers/count-of-monte-cristo.jpg",
    default: "/images/covers/count-of-monte-cristo.jpg"
  },
  'adventures-of-tom-sawyer': {
    st_petersburg_fence: "/images/covers/adventures-of-tom-sawyer.jpg",
    village_schoolhouse_yard: "/images/covers/adventures-of-tom-sawyer.jpg",
    midnight_graveyard_elms: "/images/covers/adventures-of-tom-sawyer.jpg",
    mississippi_jackson_island: "/images/covers/adventures-of-tom-sawyer.jpg",
    missouri_courthouse_room: "/images/covers/adventures-of-tom-sawyer.jpg",
    mcdougal_limestone_cave: "/images/covers/adventures-of-tom-sawyer.jpg",
    default: "/images/covers/adventures-of-tom-sawyer.jpg"
  },
  'dracula': {
    castle_dracula_precipice: "/images/covers/dracula.jpg",
    whitby_cliff_abbey: "/images/covers/dracula.jpg",
    london_seward_asylum: "/images/covers/dracula.jpg",
    highgate_foggy_crypt: "/images/covers/dracula.jpg",
    carfax_ancient_chapel: "/images/covers/dracula.jpg",
    borgo_pass_snow_chase: "/images/covers/dracula.jpg",
    default: "/images/covers/dracula.jpg"
  },
  'narrative-frederick-douglass': {
    maryland_plantation_dusk: "/images/covers/narrative-frederick-douglass.jpg",
    baltimore_brick_street: "/images/covers/narrative-frederick-douglass.jpg",
    st_michaels_farm_fields: "/images/covers/narrative-frederick-douglass.jpg",
    chesapeake_schooner_dawn: "/images/covers/narrative-frederick-douglass.jpg",
    new_bedford_wharf_morning: "/images/covers/narrative-frederick-douglass.jpg",
    default: "/images/covers/narrative-frederick-douglass.jpg"
  },
  'letters-from-a-stoic': {
    campania_villa_colonnade: "/images/covers/letters-from-a-stoic.jpg",
    roman_study_scrolls: "/images/covers/letters-from-a-stoic.jpg",
    appian_way_cypresses: "/images/covers/letters-from-a-stoic.jpg",
    bay_of_naples_dusk: "/images/covers/letters-from-a-stoic.jpg",
    stoic_courtyard_garden: "/images/covers/letters-from-a-stoic.jpg",
    default: "/images/covers/letters-from-a-stoic.jpg"
  },
  'discourses-and-enchiridion': {
    nicopolis_stone_portico: "/images/covers/discourses-and-enchiridion.jpg",
    olive_grove_courtyard: "/images/covers/discourses-and-enchiridion.jpg",
    ionian_sunset_colonnade: "/images/covers/discourses-and-enchiridion.jpg",
    roman_civic_forum: "/images/covers/discourses-and-enchiridion.jpg",
    philosophers_evening_lamp: "/images/covers/discourses-and-enchiridion.jpg",
    default: "/images/covers/discourses-and-enchiridion.jpg"
  },
  'treasure-island': {
    admiral_benbow_cove: "/images/covers/treasure-island.jpg",
    bristol_harbor_quays: "/images/covers/treasure-island.jpg",
    hispaniola_open_sea: "/images/covers/treasure-island.jpg",
    spyglass_hill_jungle: "/images/covers/treasure-island.jpg",
    island_timber_stockade: "/images/covers/treasure-island.jpg",
    north_inlet_moonlight: "/images/covers/treasure-island.jpg",
    default: "/images/covers/treasure-island.jpg"
  },
  'imitation-of-christ': {
    gothic_cloister_dawn: "/images/covers/imitation-of-christ.jpg",
    scriptorium_candlelight: "/images/covers/imitation-of-christ.jpg",
    chapel_stone_nave: "/images/covers/imitation-of-christ.jpg",
    monastery_garden_path: "/images/covers/imitation-of-christ.jpg",
    default: "/images/covers/imitation-of-christ.jpg"
  },
  'panchatantra': {
    banyan_forest_lotus: "/images/covers/panchatantra.jpg",
    mahilaropya_palace_court: "/images/covers/panchatantra.jpg",
    riverbank_jambu_tree: "/images/covers/panchatantra.jpg",
    owl_cave_mountain: "/images/covers/panchatantra.jpg",
    village_banyan_road: "/images/covers/panchatantra.jpg",
    default: "/images/covers/panchatantra.jpg"
  },
  'the-prophet': {
    orphalese_cedar_headland: "/images/covers/the-prophet.jpg",
    temple_steps_marble: "/images/covers/the-prophet.jpg",
    harbor_stone_seawall: "/images/covers/the-prophet.jpg",
    vineyard_hillside_dusk: "/images/covers/the-prophet.jpg",
    default: "/images/covers/the-prophet.jpg"
  },
  'plain-tales-from-the-hills': {
    shimla_cedar_ridge: "/images/covers/plain-tales-from-the-hills.jpg",
    lahore_cantonment_veranda: "/images/covers/plain-tales-from-the-hills.jpg",
    mountain_mall_dusk: "/images/covers/plain-tales-from-the-hills.jpg",
    officers_mess_lamplight: "/images/covers/plain-tales-from-the-hills.jpg",
    bazaar_archways_noon: "/images/covers/plain-tales-from-the-hills.jpg",
    default: "/images/covers/plain-tales-from-the-hills.jpg"
  },
  'journey-to-the-west': {
    flower_fruit_waterfall: "/images/covers/journey-to-the-west.jpg",
    jade_palace_clouds: "/images/covers/journey-to-the-west.jpg",
    five_elements_mountain: "/images/covers/journey-to-the-west.jpg",
    western_pilgrimage_road: "/images/covers/journey-to-the-west.jpg",
    flaming_mountains_ridge: "/images/covers/journey-to-the-west.jpg",
    vulture_peak_temple: "/images/covers/journey-to-the-west.jpg",
    default: "/images/covers/journey-to-the-west.jpg"
  },
  'fear-and-trembling': {
    moriah_misty_ridge: "/images/covers/fear-and-trembling.jpg",
    copenhagen_winter_study: "/images/covers/fear-and-trembling.jpg",
    copenhagen_cobble_walk: "/images/covers/fear-and-trembling.jpg",
    solitary_heather_moor: "/images/covers/fear-and-trembling.jpg",
    default: "/images/covers/fear-and-trembling.jpg"
  },
  'madame-bovary': {
    rouen_schoolroom: "/images/covers/madame-bovary.jpg",
    les_bertaux_farm: "/images/covers/madame-bovary.jpg",
    tostes_parlor: "/images/covers/madame-bovary.jpg",
    vaubyessard_ballroom: "/images/covers/madame-bovary.jpg",
    yonville_market_square: "/images/covers/madame-bovary.jpg",
    lion_dor_inn: "/images/covers/madame-bovary.jpg",
    bovary_yonville_garden: "/images/covers/madame-bovary.jpg",
    homais_pharmacy: "/images/covers/madame-bovary.jpg",
    yonville_church_parish: "/images/covers/madame-bovary.jpg",
    agricultural_show_square: "/images/covers/madame-bovary.jpg",
    normandy_autumn_woods: "/images/covers/madame-bovary.jpg",
    la_huchette_chateau: "/images/covers/madame-bovary.jpg",
    rouen_opera_house: "/images/covers/madame-bovary.jpg",
    rouen_cathedral_nave: "/images/covers/madame-bovary.jpg",
    rouen_hotel_room: "/images/covers/madame-bovary.jpg",
    yonville_arbor_twilight: "/images/covers/madame-bovary.jpg",
    default: "/images/covers/madame-bovary.jpg"
  },
  'the-catcher-in-the-rye': {
    pencey_winter_hillside: "/images/covers/the-catcher-in-the-rye.jpg",
    pencey_dorm_hallway: "/images/covers/the-catcher-in-the-rye.jpg",
    penn_station_night: "/images/covers/the-catcher-in-the-rye.jpg",
    edmont_hotel_lobby: "/images/covers/the-catcher-in-the-rye.jpg",
    central_park_lagoon: "/images/covers/the-catcher-in-the-rye.jpg",
    rockefeller_ice_rink: "/images/covers/the-catcher-in-the-rye.jpg",
    natural_history_hall: "/images/covers/the-catcher-in-the-rye.jpg",
    caulfield_parlor_night: "/images/covers/the-catcher-in-the-rye.jpg",
    antolini_manhattan_study: "/images/covers/the-catcher-in-the-rye.jpg",
    central_park_carousel: "/images/covers/the-catcher-in-the-rye.jpg",
    default: "/images/covers/the-catcher-in-the-rye.jpg"
  },
  'to-kill-a-mockingbird': {
    finch_porch_summer: "/images/covers/to-kill-a-mockingbird.jpg",
    radley_oak_lane: "/images/covers/to-kill-a-mockingbird.jpg",
    maycomb_jailhouse_night: "/images/covers/to-kill-a-mockingbird.jpg",
    maycomb_courthouse_hall: "/images/covers/to-kill-a-mockingbird.jpg",
    maycomb_oak_woods_night: "/images/covers/to-kill-a-mockingbird.jpg",
    radley_porch_twilight: "/images/covers/to-kill-a-mockingbird.jpg",
    default: "/images/covers/to-kill-a-mockingbird.jpg"
  },
  'the-grapes-of-wrath': {
    oklahoma_dust_farm: "/images/covers/the-grapes-of-wrath.jpg",
    route_sixty_six_road: "/images/covers/the-grapes-of-wrath.jpg",
    mojave_desert_night: "/images/covers/the-grapes-of-wrath.jpg",
    california_valley_dawn: "/images/covers/the-grapes-of-wrath.jpg",
    hooverville_river_camp: "/images/covers/the-grapes-of-wrath.jpg",
    weedpatch_sanitary_camp: "/images/covers/the-grapes-of-wrath.jpg",
    peach_orchard_fence: "/images/covers/the-grapes-of-wrath.jpg",
    flooded_boxcar_barn: "/images/covers/the-grapes-of-wrath.jpg",
    default: "/images/covers/the-grapes-of-wrath.jpg"
  },
  'faust': {
    auerbach_wine_cellar: "/images/covers/faust.jpg",
    brocken_walpurgis_peak: "/images/covers/faust.jpg",
    cathedral_stone_alcove: "/images/covers/faust.jpg",
    celestial_throne_cosmos: "/images/covers/faust.jpg",
    cobblestone_town_street: "/images/covers/faust.jpg",
    easter_city_gate_meadow: "/images/covers/faust.jpg",
    gothic_study_candlelight: "/images/covers/faust.jpg",
    iron_dungeon_cell: "/images/covers/faust.jpg",
    margaret_evening_chamber: "/images/covers/faust.jpg",
    martha_parlor_lamp: "/images/covers/faust.jpg",
    moonlit_flower_garden: "/images/covers/faust.jpg",
    stormy_forest_cavern: "/images/covers/faust.jpg",
    stormy_moor_twilight: "/images/covers/faust.jpg",
    witches_cauldron_kitchen: "/images/covers/faust.jpg",
    wooden_theatre_stage: "/images/covers/faust.jpg",
    default: "/images/covers/faust.jpg"
  },
  'the-decameron': {
    fiesole_villa_courtyard: "/images/covers/the-decameron.jpg",
    florentine_lantern_lane: "/images/covers/the-decameron.jpg",
    mediterranean_harbor_dusk: "/images/covers/the-decameron.jpg",
    palazzo_grand_hall: "/images/covers/the-decameron.jpg",
    renaissance_banquet_loggia: "/images/covers/the-decameron.jpg",
    salerno_moonlit_balcony: "/images/covers/the-decameron.jpg",
    santa_maria_novella_plague: "/images/covers/the-decameron.jpg",
    tuscan_countryside_inn: "/images/covers/the-decameron.jpg",
    tuscan_walled_garden: "/images/covers/the-decameron.jpg",
    valley_of_the_ladies_pool: "/images/covers/the-decameron.jpg",
    default: "/images/covers/the-decameron.jpg"
  },
  'oedipus-rex': {
    thebes_palace_altars: "/images/covers/oedipus-rex.jpg",
    thebes_colonnade_sunlight: "/images/covers/oedipus-rex.jpg",
    thebes_palace_courtyard: "/images/covers/oedipus-rex.jpg",
    thebes_altar_incense: "/images/covers/oedipus-rex.jpg",
    thebes_storm_portico: "/images/covers/oedipus-rex.jpg",
    thebes_twilight_steps: "/images/covers/oedipus-rex.jpg",
    default: "/images/covers/oedipus-rex.jpg"
  },
  'critique-of-pure-reason': {
    cathedral_vault_dialectic: "/images/covers/critique-of-pure-reason.jpg",
    celestial_geometry_observatory: "/images/covers/critique-of-pure-reason.jpg",
    clockwork_prism_laboratory: "/images/covers/critique-of-pure-reason.jpg",
    cosmic_antinomy_tribunal: "/images/covers/critique-of-pure-reason.jpg",
    enlightenment_library_table: "/images/covers/critique-of-pure-reason.jpg",
    konigsberg_linden_walk: "/images/covers/critique-of-pure-reason.jpg",
    konigsberg_study_candlelight: "/images/covers/critique-of-pure-reason.jpg",
    misty_baltic_horizon: "/images/covers/critique-of-pure-reason.jpg",
    default: "/images/covers/critique-of-pure-reason.jpg"
  },
  'interpretation-of-dreams': {
    bellevue_terrace: "/images/covers/interpretation-of-dreams.jpg",
    childhood_memory: "/images/covers/interpretation-of-dreams.jpg",
    consultation_room: "/images/covers/interpretation-of-dreams.jpg",
    dream_labyrinth: "/images/covers/interpretation-of-dreams.jpg",
    night_apparatus: "/images/covers/interpretation-of-dreams.jpg",
    theater_of_symbols: "/images/covers/interpretation-of-dreams.jpg",
    vienna_study: "/images/covers/interpretation-of-dreams.jpg",
    default: "/images/covers/interpretation-of-dreams.jpg"
  },
  'catch-22': {
    bomber_fuselage: "/images/covers/catch-22.jpg",
    briefing_tent: "/images/covers/catch-22.jpg",
    hospital_ward: "/images/covers/catch-22.jpg",
    mediterranean_sky: "/images/covers/catch-22.jpg",
    mess_hall_syndicate: "/images/covers/catch-22.jpg",
    officers_club: "/images/covers/catch-22.jpg",
    pianosa_airfield: "/images/covers/catch-22.jpg",
    roman_streets: "/images/covers/catch-22.jpg",
    default: "/images/covers/catch-22.jpg"
  },
  'dead-souls': {
    governors_ballroom: "/images/covers/dead-souls.jpg",
    korobochka_farmhouse: "/images/covers/dead-souls.jpg",
    manilov_estate: "/images/covers/dead-souls.jpg",
    nozdrev_manor: "/images/covers/dead-souls.jpg",
    pliushkin_ruin: "/images/covers/dead-souls.jpg",
    provincial_inn: "/images/covers/dead-souls.jpg",
    russian_troika_road: "/images/covers/dead-souls.jpg",
    sobakevich_hall: "/images/covers/dead-souls.jpg",
    tientietnikov_estate: "/images/covers/dead-souls.jpg",
    default: "/images/covers/dead-souls.jpg"
  },
  'civilized-to-death': {
    barcelona_terrace: "/images/covers/civilized-to-death.jpg",
    fertile_crescent_field: "/images/covers/civilized-to-death.jpg",
    glass_office_twilight: "/images/covers/civilized-to-death.jpg",
    hospital_research_wing: "/images/covers/civilized-to-death.jpg",
    museum_fossil_hall: "/images/covers/civilized-to-death.jpg",
    pacific_coast_camp: "/images/covers/civilized-to-death.jpg",
    savanna_hearth: "/images/covers/civilized-to-death.jpg",
    university_seminar_hall: "/images/covers/civilized-to-death.jpg",
    default: "/images/covers/civilized-to-death.jpg"
  },
  'amusing-ourselves-to-death': {
    american_classroom: "/images/covers/amusing-ourselves-to-death.jpg",
    broadcast_control_room: "/images/covers/amusing-ourselves-to-death.jpg",
    illinois_debate_square: "/images/covers/amusing-ourselves-to-death.jpg",
    las_vegas_marquee: "/images/covers/amusing-ourselves-to-death.jpg",
    nyu_seminar_room: "/images/covers/amusing-ourselves-to-death.jpg",
    print_shop_archive: "/images/covers/amusing-ourselves-to-death.jpg",
    telegraph_newsroom: "/images/covers/amusing-ourselves-to-death.jpg",
    televangelist_stage: "/images/covers/amusing-ourselves-to-death.jpg",
    default: "/images/covers/amusing-ourselves-to-death.jpg"
  },
  'bleak-house': {
    bleak_house_parlor: "/images/covers/bleak-house.jpg",
    chancery_fog: "/images/covers/bleak-house.jpg",
    chesney_wold: "/images/covers/bleak-house.jpg",
    cook_court_stationery: "/images/covers/bleak-house.jpg",
    london_lodgings: "/images/covers/bleak-house.jpg",
    tom_all_alones: "/images/covers/bleak-house.jpg",
    tulkinghorn_chambers: "/images/covers/bleak-house.jpg",
    yorkshire_cottage: "/images/covers/bleak-house.jpg",
    default: "/images/covers/bleak-house.jpg"
  },
  'the-red-and-the-black': {
    besancon_courthouse: "/images/covers/the-red-and-the-black.jpg",
    besancon_prison_tower: "/images/covers/the-red-and-the-black.jpg",
    besancon_seminary: "/images/covers/the-red-and-the-black.jpg",
    hotel_de_la_mole: "/images/covers/the-red-and-the-black.jpg",
    paris_opera_box: "/images/covers/the-red-and-the-black.jpg",
    renal_chateau: "/images/covers/the-red-and-the-black.jpg",
    vergy_gardens: "/images/covers/the-red-and-the-black.jpg",
    verrieres_town: "/images/covers/the-red-and-the-black.jpg",
    default: "/images/covers/the-red-and-the-black.jpg"
  },
  'tristram-shandy': {
    country_road_inn: "/images/covers/tristram-shandy.jpg",
    french_post_chaise: "/images/covers/tristram-shandy.jpg",
    languedoc_vineyard: "/images/covers/tristram-shandy.jpg",
    shandy_hall_parlor: "/images/covers/tristram-shandy.jpg",
    shandy_library: "/images/covers/tristram-shandy.jpg",
    toby_bowling_green: "/images/covers/tristram-shandy.jpg",
    wadman_sentry_box: "/images/covers/tristram-shandy.jpg",
    yorkshire_parsonage: "/images/covers/tristram-shandy.jpg",
    default: "/images/covers/tristram-shandy.jpg"
  },
  'gargantua-and-pantagruel': {
    abbey_of_theleme: "/images/covers/gargantua-and-pantagruel.jpg",
    enchanted_archipelago: "/images/covers/gargantua-and-pantagruel.jpg",
    oracle_temple: "/images/covers/gargantua-and-pantagruel.jpg",
    panurge_ship_deck: "/images/covers/gargantua-and-pantagruel.jpg",
    paris_university: "/images/covers/gargantua-and-pantagruel.jpg",
    picrochole_battlefield: "/images/covers/gargantua-and-pantagruel.jpg",
    touraine_vineyard: "/images/covers/gargantua-and-pantagruel.jpg",
    utopia_court: "/images/covers/gargantua-and-pantagruel.jpg",
    default: "/images/covers/gargantua-and-pantagruel.jpg"
  },
  'the-tale-of-genji': {
    akashi_bay: "/images/covers/the-tale-of-genji.jpg",
    court_cherry_pavilion: "/images/covers/the-tale-of-genji.jpg",
    imperial_kyoto_palace: "/images/covers/the-tale-of-genji.jpg",
    kitayama_temple: "/images/covers/the-tale-of-genji.jpg",
    nijo_pavilion: "/images/covers/the-tale-of-genji.jpg",
    rokujo_gardens: "/images/covers/the-tale-of-genji.jpg",
    suma_seashore: "/images/covers/the-tale-of-genji.jpg",
    uji_autumn_hills: "/images/covers/the-tale-of-genji.jpg",
    default: "/images/covers/the-tale-of-genji.jpg"
  },
  'things-fall-apart': {
    colonial_courthouse: "/images/covers/things-fall-apart.jpg",
    evil_forest_church: "/images/covers/things-fall-apart.jpg",
    mbanta_homestead: "/images/covers/things-fall-apart.jpg",
    okonkwo_compound: "/images/covers/things-fall-apart.jpg",
    oracle_hills_cave: "/images/covers/things-fall-apart.jpg",
    umuofia_ilo_square: "/images/covers/things-fall-apart.jpg",
    village_meeting_ground: "/images/covers/things-fall-apart.jpg",
    yam_harvest_fields: "/images/covers/things-fall-apart.jpg",
    default: "/images/covers/things-fall-apart.jpg"
  },
  'shakespeares-sonnets': {
    autumn_orchard: "/images/covers/shakespeares-sonnets.jpg",
    candlelit_study: "/images/covers/shakespeares-sonnets.jpg",
    elizabethan_garden: "/images/covers/shakespeares-sonnets.jpg",
    moonlit_shore: "/images/covers/shakespeares-sonnets.jpg",
    ruined_abbey: "/images/covers/shakespeares-sonnets.jpg",
    stormy_terrace: "/images/covers/shakespeares-sonnets.jpg",
    summer_meadow: "/images/covers/shakespeares-sonnets.jpg",
    sunlit_courtyard: "/images/covers/shakespeares-sonnets.jpg",
    tudor_gallery: "/images/covers/shakespeares-sonnets.jpg",
    twilight_road: "/images/covers/shakespeares-sonnets.jpg",
    velvet_chamber: "/images/covers/shakespeares-sonnets.jpg",
    winter_cloister: "/images/covers/shakespeares-sonnets.jpg",
    default: "/images/covers/shakespeares-sonnets.jpg"
  },
  'twelfth-night': {
    courtyard_before_olivia: "/images/covers/twelfth-night.jpg",
    dark_chamber: "/images/covers/twelfth-night.jpg",
    duke_palace_hall: "/images/covers/twelfth-night.jpg",
    illyrian_seacoast: "/images/covers/twelfth-night.jpg",
    illyrian_street: "/images/covers/twelfth-night.jpg",
    olivia_drawing_room: "/images/covers/twelfth-night.jpg",
    olivia_garden: "/images/covers/twelfth-night.jpg",
    olivia_parlor: "/images/covers/twelfth-night.jpg",
    palace_music_room: "/images/covers/twelfth-night.jpg",
    default: "/images/covers/twelfth-night.jpg"
  },
  'lord-of-the-flies': {
    assembly_platform: "/images/covers/lord-of-the-flies.jpg",
    beach_shelters: "/images/covers/lord-of-the-flies.jpg",
    burning_beach: "/images/covers/lord-of-the-flies.jpg",
    castle_rock: "/images/covers/lord-of-the-flies.jpg",
    coral_lagoon: "/images/covers/lord-of-the-flies.jpg",
    forest_glade: "/images/covers/lord-of-the-flies.jpg",
    mountain_summit: "/images/covers/lord-of-the-flies.jpg",
    storm_beach: "/images/covers/lord-of-the-flies.jpg",
    default: "/images/covers/lord-of-the-flies.jpg"
  },
  'a-passage-to-india': {
    aziz_bungalow: "/images/covers/a-passage-to-india.jpg",
    british_club: "/images/covers/a-passage-to-india.jpg",
    chandrapore_bazaar: "/images/covers/a-passage-to-india.jpg",
    chandrapore_courtroom: "/images/covers/a-passage-to-india.jpg",
    chandrapore_plain: "/images/covers/a-passage-to-india.jpg",
    club_gardens: "/images/covers/a-passage-to-india.jpg",
    college_garden: "/images/covers/a-passage-to-india.jpg",
    colonial_office: "/images/covers/a-passage-to-india.jpg",
    marabar_caves: "/images/covers/a-passage-to-india.jpg",
    marabar_hills: "/images/covers/a-passage-to-india.jpg",
    mau_guest_house: "/images/covers/a-passage-to-india.jpg",
    mau_hills: "/images/covers/a-passage-to-india.jpg",
    mau_tank: "/images/covers/a-passage-to-india.jpg",
    mau_temple: "/images/covers/a-passage-to-india.jpg",
    mcbride_bungalow: "/images/covers/a-passage-to-india.jpg",
    moonlit_road: "/images/covers/a-passage-to-india.jpg",
    mughal_mosque: "/images/covers/a-passage-to-india.jpg",
    railway_station: "/images/covers/a-passage-to-india.jpg",
    venice_harbor: "/images/covers/a-passage-to-india.jpg",
    default: "/images/covers/a-passage-to-india.jpg"
  },
  'the-plague': {
    oran_streets: "/images/covers/the-plague.jpg",
    oran_clinic: "/images/covers/the-plague.jpg",
    oran_harbor: "/images/covers/the-plague.jpg",
    oran_cathedral: "/images/covers/the-plague.jpg",
    default: "/images/covers/the-plague.jpg"
  },
  'the-tin-drum': {
    danzig_asylum: "/images/covers/the-tin-drum.jpg",
    danzig_cobbles: "/images/covers/the-tin-drum.jpg",
    danzig_plaza: "/images/covers/the-tin-drum.jpg",
    default: "/images/covers/the-tin-drum.jpg"
  },
  'midnights-children': {
    bombay_factory: "/images/covers/midnights-children.jpg",
    bombay_veranda: "/images/covers/midnights-children.jpg",
    delhi_ghetto: "/images/covers/midnights-children.jpg",
    default: "/images/covers/midnights-children.jpg"
  },
  'pedro-paramo': {
    comala_road: "/images/covers/pedro-paramo.jpg",
    comala_arches: "/images/covers/pedro-paramo.jpg",
    comala_hacienda: "/images/covers/pedro-paramo.jpg",
    default: "/images/covers/pedro-paramo.jpg"
  },
  'the-portrait-of-a-lady': {
    gardencourt_lawn: "/images/covers/the-portrait-of-a-lady.jpg",
    london_drawing_room: "/images/covers/the-portrait-of-a-lady.jpg",
    florence_villa: "/images/covers/the-portrait-of-a-lady.jpg",
    roman_palazzo: "/images/covers/the-portrait-of-a-lady.jpg",
    default: "/images/covers/the-portrait-of-a-lady.jpg"
  },
  'sentimental-education': {
    seine_steamboat_deck: "/images/covers/sentimental-education.jpg",
    nogent_provincial_garden: "/images/covers/sentimental-education.jpg",
    latin_quarter_lodgings: "/images/covers/sentimental-education.jpg",
    lart_industriel_gallery: "/images/covers/sentimental-education.jpg",
    arnoux_parisian_parlor: "/images/covers/sentimental-education.jpg",
    parisian_cafe_boulevard: "/images/covers/sentimental-education.jpg",
    rosanette_masquerade_salon: "/images/covers/sentimental-education.jpg",
    dambreuse_aristocratic_mansion: "/images/covers/sentimental-education.jpg",
    champ_de_mars_racecourse: "/images/covers/sentimental-education.jpg",
    paris_barricades_1848: "/images/covers/sentimental-education.jpg",
    fontainebleau_forest_palace: "/images/covers/sentimental-education.jpg",
    paris_twilight_auction: "/images/covers/sentimental-education.jpg",
    default: "/images/covers/sentimental-education.jpg"
  },
  'the-histories': {
    aegean_marble_coast: "/images/covers/the-histories.jpg",
    sardis_golden_palace: "/images/covers/the-histories.jpg",
    nile_temple_sands: "/images/covers/the-histories.jpg",
    persepolis_royal_court: "/images/covers/the-histories.jpg",
    thermopylae_mountain_pass: "/images/covers/the-histories.jpg",
    salamis_naval_strait: "/images/covers/the-histories.jpg",
    default: "/images/covers/the-histories.jpg"
  },
  'history-of-the-peloponnesian-war': {
    athenian_pnyx_assembly: "/images/covers/history-of-the-peloponnesian-war.jpg",
    spartan_council_hall: "/images/covers/history-of-the-peloponnesian-war.jpg",
    piraeus_war_harbor: "/images/covers/history-of-the-peloponnesian-war.jpg",
    attica_plague_walls: "/images/covers/history-of-the-peloponnesian-war.jpg",
    melos_island_citadel: "/images/covers/history-of-the-peloponnesian-war.jpg",
    syracuse_great_harbor: "/images/covers/history-of-the-peloponnesian-war.jpg",
    default: "/images/covers/history-of-the-peloponnesian-war.jpg"
  },
  'the-analects': {
    lu_scholar_pavilion: "/images/covers/the-analects.jpg",
    bamboo_courtyard_garden: "/images/covers/the-analects.jpg",
    ancient_ancestral_hall: "/images/covers/the-analects.jpg",
    mountain_road_carriage: "/images/covers/the-analects.jpg",
    duke_audience_court: "/images/covers/the-analects.jpg",
    default: "/images/covers/the-analects.jpg"
  },
  'the-social-contract': {
    geneva_lakefront_promenade: "/images/covers/the-social-contract.jpg",
    enlightenment_study_desk: "/images/covers/the-social-contract.jpg",
    civic_assembly_square: "/images/covers/the-social-contract.jpg",
    roman_forum_colonnade: "/images/covers/the-social-contract.jpg",
    default: "/images/covers/the-social-contract.jpg"
  },
  'if-this-is-a-man': {
    winter_railway_platform: "/images/covers/if-this-is-a-man.jpg",
    monowitz_wooden_barracks: "/images/covers/if-this-is-a-man.jpg",
    buna_factory_yard: "/images/covers/if-this-is-a-man.jpg",
    chemistry_lab_bench: "/images/covers/if-this-is-a-man.jpg",
    default: "/images/covers/if-this-is-a-man.jpg"
  },
  'the-diary-of-a-young-girl': {
    amsterdam_canal_street: "/images/covers/the-diary-of-a-young-girl.jpg",
    secret_annex_bookcase: "/images/covers/the-diary-of-a-young-girl.jpg",
    annex_study_table: "/images/covers/the-diary-of-a-young-girl.jpg",
    attic_chestnut_window: "/images/covers/the-diary-of-a-young-girl.jpg",
    default: "/images/covers/the-diary-of-a-young-girl.jpg"
  },
  'a-room-of-ones-own': {
    oxbridge_river_meadow: "/images/covers/a-room-of-ones-own.jpg",
    british_museum_dome: "/images/covers/a-room-of-ones-own.jpg",
    elizabethan_stage_alley: "/images/covers/a-room-of-ones-own.jpg",
    bloomsbury_writing_room: "/images/covers/a-room-of-ones-own.jpg",
    default: "/images/covers/a-room-of-ones-own.jpg"
  },
  'the-second-sex': {
    saint_germain_cafe: "/images/covers/the-second-sex.jpg",
    sorbonne_lecture_hall: "/images/covers/the-second-sex.jpg",
    left_bank_bookshop: "/images/covers/the-second-sex.jpg",
    paris_balcony_dawn: "/images/covers/the-second-sex.jpg",
    default: "/images/covers/the-second-sex.jpg"
  },
  'the-oresteia': {
    mycenae_lion_gate: "/images/covers/the-oresteia.jpg",
    agamemnon_tomb_courtyard: "/images/covers/the-oresteia.jpg",
    athena_areopagus_court: "/images/covers/the-oresteia.jpg",
    default: "/images/covers/the-oresteia.jpg"
  },
  'medea': {
    corinth_palace_courtyard: "/images/covers/medea.jpg",
    corinth_bridal_altar: "/images/covers/medea.jpg",
    default: "/images/covers/medea.jpg"
  },
  'antigone': {
    thebes_palace_gates: "/images/covers/antigone.jpg",
    theban_rock_tomb: "/images/covers/antigone.jpg",
    default: "/images/covers/antigone.jpg"
  },
  'politics': {
    lyceum_olive_colonnade: "/images/covers/politics.jpg",
    athenian_civic_agora: "/images/covers/politics.jpg",
    default: "/images/covers/politics.jpg"
  },
  'the-dhammapada': {
    bodhi_lotus_sunrise: "/images/covers/the-dhammapada.jpg",
    forest_hermitage_path: "/images/covers/the-dhammapada.jpg",
    default: "/images/covers/the-dhammapada.jpg"
  },
  'julius-caesar': {
    antony_house_rome: "/images/covers/julius-caesar.jpg",
    brutus_house_street: "/images/covers/julius-caesar.jpg",
    brutus_orchard_night: "/images/covers/julius-caesar.jpg",
    brutus_tent_night: "/images/covers/julius-caesar.jpg",
    burning_roman_street: "/images/covers/julius-caesar.jpg",
    caesar_palace_dawn: "/images/covers/julius-caesar.jpg",
    capitol_approach_street: "/images/covers/julius-caesar.jpg",
    philippi_battle_clash: "/images/covers/julius-caesar.jpg",
    philippi_battlefield: "/images/covers/julius-caesar.jpg",
    philippi_battlefield_smoke: "/images/covers/julius-caesar.jpg",
    philippi_hillside: "/images/covers/julius-caesar.jpg",
    philippi_twilight_rocks: "/images/covers/julius-caesar.jpg",
    roman_forum_pulpit: "/images/covers/julius-caesar.jpg",
    roman_public_square: "/images/covers/julius-caesar.jpg",
    roman_senate_capitol: "/images/covers/julius-caesar.jpg",
    roman_street_triumph: "/images/covers/julius-caesar.jpg",
    sardis_camp_dusk: "/images/covers/julius-caesar.jpg",
    stormy_roman_street: "/images/covers/julius-caesar.jpg",
    default: "/images/covers/julius-caesar.jpg"
  },
  'the-gulag-archipelago': {
    camp_infirmary_night: "/images/covers/the-gulag-archipelago.jpg",
    dim_drafting_room: "/images/covers/the-gulag-archipelago.jpg",
    kazakh_steppe_camp: "/images/covers/the-gulag-archipelago.jpg",
    kazakh_village_dusk: "/images/covers/the-gulag-archipelago.jpg",
    prison_cell_stone: "/images/covers/the-gulag-archipelago.jpg",
    siberian_camp_yard: "/images/covers/the-gulag-archipelago.jpg",
    siberian_winter_watchtower: "/images/covers/the-gulag-archipelago.jpg",
    winter_rail_station: "/images/covers/the-gulag-archipelago.jpg",
    default: "/images/covers/the-gulag-archipelago.jpg"
  },
  'vanity-fair': {
    brussels_waterloo_eve: "/images/covers/vanity-fair.jpg",
    mayfair_salon_dusk: "/images/covers/vanity-fair.jpg",
    queens_crawley_estate: "/images/covers/vanity-fair.jpg",
    regency_ballroom_chandelier: "/images/covers/vanity-fair.jpg",
    russell_square_parlor: "/images/covers/vanity-fair.jpg",
    default: "/images/covers/vanity-fair.jpg"
  },
  'tess-of-the-durbervilles': {
    flintcomb_ash_frost: "/images/covers/tess-of-the-durbervilles.jpg",
    marlott_cottage_autumn: "/images/covers/tess-of-the-durbervilles.jpg",
    stonehenge_dawn_mist: "/images/covers/tess-of-the-durbervilles.jpg",
    talbothays_dairy_valley: "/images/covers/tess-of-the-durbervilles.jpg",
    wellbridge_manor_hearth: "/images/covers/tess-of-the-durbervilles.jpg",
    wessex_crossroads_dusk: "/images/covers/tess-of-the-durbervilles.jpg",
    wessex_meadow_twilight: "/images/covers/tess-of-the-durbervilles.jpg",
    default: "/images/covers/tess-of-the-durbervilles.jpg"
  },
  'pere-goriot': {
    faubourg_saint_germain_salon: "/images/covers/pere-goriot.jpg",
    goriot_garret_candlelight: "/images/covers/pere-goriot.jpg",
    latin_quarter_dusk: "/images/covers/pere-goriot.jpg",
    maison_vauquer_parlor: "/images/covers/pere-goriot.jpg",
    palais_royal_evening: "/images/covers/pere-goriot.jpg",
    vauquer_dining_room_drama: "/images/covers/pere-goriot.jpg",
    vauquer_garden_twilight: "/images/covers/pere-goriot.jpg",
    default: "/images/covers/pere-goriot.jpg"
  },
  'the-charterhouse-of-parma': {
    farnese_tower_parma: "/images/covers/the-charterhouse-of-parma.jpg",
    lake_como_villa: "/images/covers/the-charterhouse-of-parma.jpg",
    parma_orangery_night: "/images/covers/the-charterhouse-of-parma.jpg",
    parma_palace_salon: "/images/covers/the-charterhouse-of-parma.jpg",
    waterloo_muddy_roads: "/images/covers/the-charterhouse-of-parma.jpg",
    default: "/images/covers/the-charterhouse-of-parma.jpg"
  },
  'buddenbrooks': {
    buddenbrook_music_salon: "/images/covers/buddenbrooks.jpg",
    lubeck_counting_house: "/images/covers/buddenbrooks.jpg",
    meng_street_banquet: "/images/covers/buddenbrooks.jpg",
    travemunde_baltic_shore: "/images/covers/buddenbrooks.jpg",
    default: "/images/covers/buddenbrooks.jpg"
  },
  'sons-and-lovers': {
    bestwood_colliery_row: "/images/covers/sons-and-lovers.jpg",
    lincolnshire_sea_dusk: "/images/covers/sons-and-lovers.jpg",
    nottingham_factory_dusk: "/images/covers/sons-and-lovers.jpg",
    willey_farm_orchard: "/images/covers/sons-and-lovers.jpg",
    default: "/images/covers/sons-and-lovers.jpg"
  },
  'nostromo': {
    golfo_placido_night: "/images/covers/nostromo.jpg",
    great_isabel_lighthouse: "/images/covers/nostromo.jpg",
    sulaco_harbor_mountain: "/images/covers/nostromo.jpg",
    default: "/images/covers/nostromo.jpg"
  },
  'for-whom-the-bell-tolls': {
    gorge_bridge_dawn: "/images/covers/for-whom-the-bell-tolls.jpg",
    guadarrama_pine_ridge: "/images/covers/for-whom-the-bell-tolls.jpg",
    guerrilla_mountain_cave: "/images/covers/for-whom-the-bell-tolls.jpg",
    snowy_mountain_camp: "/images/covers/for-whom-the-bell-tolls.jpg",
    default: "/images/covers/for-whom-the-bell-tolls.jpg"
  },
  'a-farewell-to-arms': {
    caporetto_mud_retreat: "/images/covers/a-farewell-to-arms.jpg",
    gorizia_front_rain: "/images/covers/a-farewell-to-arms.jpg",
    lake_maggiore_rowboat: "/images/covers/a-farewell-to-arms.jpg",
    milan_hospital_balcony: "/images/covers/a-farewell-to-arms.jpg",
    montreux_alpine_snow: "/images/covers/a-farewell-to-arms.jpg",
    default: "/images/covers/a-farewell-to-arms.jpg"
  },
  'east-of-eden': {
    salinas_town_dusk: "/images/covers/east-of-eden.jpg",
    salinas_valley_ranch: "/images/covers/east-of-eden.jpg",
    trask_house_parlor: "/images/covers/east-of-eden.jpg",
    default: "/images/covers/east-of-eden.jpg"
  },
  'of-mice-and-men': {
    ranch_bunkhouse_dusk: "/images/covers/of-mice-and-men.jpg",
    salinas_river_camp: "/images/covers/of-mice-and-men.jpg",
    default: "/images/covers/of-mice-and-men.jpg"
  },
  'the-age-of-innocence': {
    academy_of_music_opera: "/images/covers/the-age-of-innocence.jpg",
    fifth_avenue_parlor: "/images/covers/the-age-of-innocence.jpg",
    default: "/images/covers/the-age-of-innocence.jpg"
  },
  'the-little-prince': {
    asteroid_rose_stars: "/images/covers/the-little-prince.jpg",
    golden_wheat_fox: "/images/covers/the-little-prince.jpg",
    sahara_biplane_dusk: "/images/covers/the-little-prince.jpg",
    starry_planets_cosmos: "/images/covers/the-little-prince.jpg",
    default: "/images/covers/the-little-prince.jpg"
  },
  'the-merchant-of-venice': {
    belmont_casket_hall: "/images/covers/the-merchant-of-venice.jpg",
    belmont_moonlit_garden: "/images/covers/the-merchant-of-venice.jpg",
    shylock_canal_house: "/images/covers/the-merchant-of-venice.jpg",
    venice_court_of_justice: "/images/covers/the-merchant-of-venice.jpg",
    venice_rialto_canal: "/images/covers/the-merchant-of-venice.jpg",
    default: "/images/covers/the-merchant-of-venice.jpg"
  },
  'name-of-the-rose': {
    abbey_snow_approach: "/images/covers/name-of-the-rose.jpg",
    burning_aedificium_night: "/images/covers/name-of-the-rose.jpg",
    chapter_house_inquisition: "/images/covers/name-of-the-rose.jpg",
    labyrinth_library_vault: "/images/covers/name-of-the-rose.jpg",
    scriptorium_illuminated: "/images/covers/name-of-the-rose.jpg",
    default: "/images/covers/name-of-the-rose.jpg"
  },
  'the-man-without-qualities': {
    diotima_habsburg_salon: "/images/covers/the-man-without-qualities.jpg",
    imperial_library_hall: "/images/covers/the-man-without-qualities.jpg",
    ulrich_garden_pavilion: "/images/covers/the-man-without-qualities.jpg",
    vienna_ringstrasse_dusk: "/images/covers/the-man-without-qualities.jpg",
    default: "/images/covers/the-man-without-qualities.jpg"
  },
  'berlin-alexanderplatz': {
    alexanderplatz_rain_neon: "/images/covers/berlin-alexanderplatz.jpg",
    berlin_tenement_tavern: "/images/covers/berlin-alexanderplatz.jpg",
    buch_asylum_ward: "/images/covers/berlin-alexanderplatz.jpg",
    freinwalde_woods_dusk: "/images/covers/berlin-alexanderplatz.jpg",
    tegel_gate_tramway: "/images/covers/berlin-alexanderplatz.jpg",
    default: "/images/covers/berlin-alexanderplatz.jpg"
  },
  'waiting-for-godot': {
    country_road_bare_tree: "/images/covers/waiting-for-godot.jpg",
    sprouting_willow_dawn: "/images/covers/waiting-for-godot.jpg",
    twilight_road_moonrise: "/images/covers/waiting-for-godot.jpg",
    default: "/images/covers/waiting-for-godot.jpg"
  },
  'molloy': {
    ballyba_dark_forest: "/images/covers/molloy.jpg",
    lousse_walled_garden: "/images/covers/molloy.jpg",
    misty_country_road: "/images/covers/molloy.jpg",
    moran_tidy_house: "/images/covers/molloy.jpg",
    mother_grey_room: "/images/covers/molloy.jpg",
    default: "/images/covers/molloy.jpg"
  },
  'under-the-volcano': {
    consul_overgrown_garden: "/images/covers/under-the-volcano.jpg",
    day_of_dead_plaza: "/images/covers/under-the-volcano.jpg",
    farolito_cantina_night: "/images/covers/under-the-volcano.jpg",
    quauhnahuac_terrace_dusk: "/images/covers/under-the-volcano.jpg",
    tomalin_bus_road: "/images/covers/under-the-volcano.jpg",
    default: "/images/covers/under-the-volcano.jpg"
  },
  'pale-fire': {
    cedarn_cabin_lamp: "/images/covers/pale-fire.jpg",
    goldsworth_porch_twilight: "/images/covers/pale-fire.jpg",
    new_wye_study_window: "/images/covers/pale-fire.jpg",
    wordsmith_campus_dusk: "/images/covers/pale-fire.jpg",
    zembla_palace_hall: "/images/covers/pale-fire.jpg",
    default: "/images/covers/pale-fire.jpg"
  },
  'the-good-soldier': {
    branshaw_autumn_lawn: "/images/covers/the-good-soldier.jpg",
    branshaw_manor_hearth: "/images/covers/the-good-soldier.jpg",
    marburg_castle_hall: "/images/covers/the-good-soldier.jpg",
    nauheim_spa_promenade: "/images/covers/the-good-soldier.jpg",
    default: "/images/covers/the-good-soldier.jpg"
  },
  'jude-the-obscure': {
    aldbrickham_rainy_lane: "/images/covers/jude-the-obscure.jpg",
    christminster_remembrance_bells: "/images/covers/jude-the-obscure.jpg",
    christminster_spires_dusk: "/images/covers/jude-the-obscure.jpg",
    marygreen_chalk_hills: "/images/covers/jude-the-obscure.jpg",
    melchester_cathedral_close: "/images/covers/jude-the-obscure.jpg",
    shaston_hilltop_mist: "/images/covers/jude-the-obscure.jpg",
    default: "/images/covers/jude-the-obscure.jpg"
  },
  'in-cold-blood': {
    finney_county_courthouse: "/images/covers/in-cold-blood.jpg",
    holcomb_kansas_plains: "/images/covers/in-cold-blood.jpg",
    kansas_highway_dusk: "/images/covers/in-cold-blood.jpg",
    valley_view_cemetery: "/images/covers/in-cold-blood.jpg",
    default: "/images/covers/in-cold-blood.jpg"
  },
  'silent-spring': {
    capitol_hearing_chamber: "/images/covers/silent-spring.jpg",
    laboratory_field_notes: "/images/covers/silent-spring.jpg",
    orchard_brook_mist: "/images/covers/silent-spring.jpg",
    quiet_american_town: "/images/covers/silent-spring.jpg",
    default: "/images/covers/silent-spring.jpg"
  },
  'the-history-of-the-decline-and-fall-of-the-roman-empire': {
    colosseum_ruins_twilight: "/images/covers/the-history-of-the-decline-and-fall-of-the-roman-empire.jpg",
    constantinople_bosphorus_dawn: "/images/covers/the-history-of-the-decline-and-fall-of-the-roman-empire.jpg",
    hagia_sophia_marble_hall: "/images/covers/the-history-of-the-decline-and-fall-of-the-roman-empire.jpg",
    roman_forum_sunset: "/images/covers/the-history-of-the-decline-and-fall-of-the-roman-empire.jpg",
    default: "/images/covers/the-history-of-the-decline-and-fall-of-the-roman-empire.jpg"
  },
  'the-varieties-of-religious-experience': {
    alpine_dawn_contemplation: "/images/covers/the-varieties-of-religious-experience.jpg",
    cathedral_stained_glass: "/images/covers/the-varieties-of-religious-experience.jpg",
    edinburgh_lecture_hall: "/images/covers/the-varieties-of-religious-experience.jpg",
    default: "/images/covers/the-varieties-of-religious-experience.jpg"
  },
  'a-brief-history-of-time': {
    cambridge_lecture_hall: "/images/covers/a-brief-history-of-time.jpg",
    cosmic_spacetime_grid: "/images/covers/a-brief-history-of-time.jpg",
    event_horizon_cosmos: "/images/covers/a-brief-history-of-time.jpg",
    starry_observatory_dome: "/images/covers/a-brief-history-of-time.jpg",
    default: "/images/covers/a-brief-history-of-time.jpg"
  },
  'germinal': {
    april_fields_dawn: "/images/covers/germinal.jpg",
    coron_miners_row: "/images/covers/germinal.jpg",
    forest_vandame_night: "/images/covers/germinal.jpg",
    montsou_plain_night: "/images/covers/germinal.jpg",
    voreux_mine_shaft: "/images/covers/germinal.jpg",
    default: "/images/covers/germinal.jpg"
  },
  'the-hunchback-of-notre-dame': {
    court_of_miracles: "/images/covers/the-hunchback-of-notre-dame.jpg",
    notre_dame_sanctuary: "/images/covers/the-hunchback-of-notre-dame.jpg",
    notre_dame_towers: "/images/covers/the-hunchback-of-notre-dame.jpg",
    palais_grand_hall: "/images/covers/the-hunchback-of-notre-dame.jpg",
    place_de_greve: "/images/covers/the-hunchback-of-notre-dame.jpg",
    default: "/images/covers/the-hunchback-of-notre-dame.jpg"
  },
  'the-three-musketeers': {
    bethune_convent_storm: "/images/covers/the-three-musketeers.jpg",
    channel_road_inn: "/images/covers/the-three-musketeers.jpg",
    la_rochelle_bastion: "/images/covers/the-three-musketeers.jpg",
    louvre_royal_salon: "/images/covers/the-three-musketeers.jpg",
    paris_musketeer_courtyard: "/images/covers/the-three-musketeers.jpg",
    default: "/images/covers/the-three-musketeers.jpg"
  },
  'oliver-twist': {
    fagin_saffron_hill: "/images/covers/oliver-twist.jpg",
    jacobs_island_rooftops: "/images/covers/oliver-twist.jpg",
    london_bridge_fog: "/images/covers/oliver-twist.jpg",
    parish_workhouse_hall: "/images/covers/oliver-twist.jpg",
    pentonville_parlor: "/images/covers/oliver-twist.jpg",
    default: "/images/covers/oliver-twist.jpg"
  },
  'a-christmas-carol': {
    counting_house_fog: "/images/covers/a-christmas-carol.jpg",
    cratchit_hearth_feast: "/images/covers/a-christmas-carol.jpg",
    fezziwig_past_snow: "/images/covers/a-christmas-carol.jpg",
    scrooge_bedchamber: "/images/covers/a-christmas-carol.jpg",
    snowy_churchyard_dawn: "/images/covers/a-christmas-carol.jpg",
    default: "/images/covers/a-christmas-carol.jpg"
  },
  'the-awakening': {
    esplanade_street_parlor: "/images/covers/the-awakening.jpg",
    grand_isle_gulf_shore: "/images/covers/the-awakening.jpg",
    grand_isle_veranda: "/images/covers/the-awakening.jpg",
    pigeon_house_garden: "/images/covers/the-awakening.jpg",
    reisz_attic_studio: "/images/covers/the-awakening.jpg",
    default: "/images/covers/the-awakening.jpg"
  },
  'my-antonia': {
    black_hawk_town_street: "/images/covers/my-antonia.jpg",
    burden_homestead_kitchen: "/images/covers/my-antonia.jpg",
    cuzak_apple_orchard: "/images/covers/my-antonia.jpg",
    nebraska_red_prairie: "/images/covers/my-antonia.jpg",
    shimerda_sod_dugout: "/images/covers/my-antonia.jpg",
    default: "/images/covers/my-antonia.jpg"
  },
  'native-son': {
    chicago_criminal_courtroom: "/images/covers/native-son.jpg",
    cook_county_jail_cell: "/images/covers/native-son.jpg",
    dalton_mansion_driveway: "/images/covers/native-son.jpg",
    snowbound_south_side_rooftop: "/images/covers/native-son.jpg",
    south_side_kitchenette: "/images/covers/native-son.jpg",
    default: "/images/covers/native-son.jpg"
  },
  'go-tell-it-on-the-mountain': {
    central_park_hilltop: "/images/covers/go-tell-it-on-the-mountain.jpg",
    harlem_dusk_avenue: "/images/covers/go-tell-it-on-the-mountain.jpg",
    harlem_tenement_parlor: "/images/covers/go-tell-it-on-the-mountain.jpg",
    storefront_church_sanctuary: "/images/covers/go-tell-it-on-the-mountain.jpg",
    threshing_floor_dawn: "/images/covers/go-tell-it-on-the-mountain.jpg",
    default: "/images/covers/go-tell-it-on-the-mountain.jpg"
  },
  'song-of-solomon': {
    danville_crumbling_manor: "/images/covers/song-of-solomon.jpg",
    not_doctor_street_porch: "/images/covers/song-of-solomon.jpg",
    pilate_wine_house: "/images/covers/song-of-solomon.jpg",
    shalimar_general_store: "/images/covers/song-of-solomon.jpg",
    solomons_leap_cliff: "/images/covers/song-of-solomon.jpg",
    default: "/images/covers/song-of-solomon.jpg"
  },
  'on-the-road': {
    denver_neon_diner: "/images/covers/on-the-road.jpg",
    mexico_city_jungle_road: "/images/covers/on-the-road.jpg",
    new_york_jazz_loft: "/images/covers/on-the-road.jpg",
    san_francisco_fog_wharf: "/images/covers/on-the-road.jpg",
    western_highway_sunset: "/images/covers/on-the-road.jpg",
    default: "/images/covers/on-the-road.jpg"
  },
  'a-clockwork-orange': {
    alexander_country_study: "/images/covers/a-clockwork-orange.jpg",
    korova_neon_bar: "/images/covers/a-clockwork-orange.jpg",
    london_twilight_cafe: "/images/covers/a-clockwork-orange.jpg",
    ludovico_clinic_theater: "/images/covers/a-clockwork-orange.jpg",
    staja_prison_chapel: "/images/covers/a-clockwork-orange.jpg",
    default: "/images/covers/a-clockwork-orange.jpg"
  },
  'one-flew-over-the-cuckoos-nest': {
    disturbed_ward_corridor: "/images/covers/one-flew-over-the-cuckoos-nest.jpg",
    misty_oregon_dawn: "/images/covers/one-flew-over-the-cuckoos-nest.jpg",
    nursing_glass_station: "/images/covers/one-flew-over-the-cuckoos-nest.jpg",
    oregon_ward_dayroom: "/images/covers/one-flew-over-the-cuckoos-nest.jpg",
    pacific_fishing_harbor: "/images/covers/one-flew-over-the-cuckoos-nest.jpg",
    default: "/images/covers/one-flew-over-the-cuckoos-nest.jpg"
  },
  'all-quiet-on-the-western-front': {
    field_hospital_ward: "/images/covers/all-quiet-on-the-western-front.jpg",
    muddy_western_trench: "/images/covers/all-quiet-on-the-western-front.jpg",
    quiet_hometown_street: "/images/covers/all-quiet-on-the-western-front.jpg",
    rest_billet_meadow: "/images/covers/all-quiet-on-the-western-front.jpg",
    shell_crater_no_mans_land: "/images/covers/all-quiet-on-the-western-front.jpg",
    default: "/images/covers/all-quiet-on-the-western-front.jpg"
  },
  'darkness-at-noon': {
    basement_stone_corridor: "/images/covers/darkness-at-noon.jpg",
    blinding_interrogation_room: "/images/covers/darkness-at-noon.jpg",
    party_museum_gallery: "/images/covers/darkness-at-noon.jpg",
    rainy_harbor_dockside: "/images/covers/darkness-at-noon.jpg",
    snowbound_prison_cell: "/images/covers/darkness-at-noon.jpg",
    default: "/images/covers/darkness-at-noon.jpg"
  },
  'much-ado-about-nothing': {
    leonato_masquerade_hall: "/images/covers/much-ado-about-nothing.jpg",
    leonato_orchard_bower: "/images/covers/much-ado-about-nothing.jpg",
    messina_chapel_altar: "/images/covers/much-ado-about-nothing.jpg",
    messina_courtyard_terrace: "/images/covers/much-ado-about-nothing.jpg",
    messina_moonlit_watch: "/images/covers/much-ado-about-nothing.jpg",
    default: "/images/covers/much-ado-about-nothing.jpg"
  },
  'as-you-like-it': {
    arden_greenwood_glade: "/images/covers/as-you-like-it.jpg",
    arden_love_tree_trail: "/images/covers/as-you-like-it.jpg",
    arden_shepherd_cottage: "/images/covers/as-you-like-it.jpg",
    ducal_palace_court: "/images/covers/as-you-like-it.jpg",
    oliver_estate_orchard: "/images/covers/as-you-like-it.jpg",
    default: "/images/covers/as-you-like-it.jpg"
  },
  'the-lion-the-witch-and-the-wardrobe': {
    beavers_dam_hearth: "/images/covers/the-lion-the-witch-and-the-wardrobe.jpg",
    cair_paravel_throne_hall: "/images/covers/the-lion-the-witch-and-the-wardrobe.jpg",
    kirke_wardrobe_room: "/images/covers/the-lion-the-witch-and-the-wardrobe.jpg",
    snowy_lamppost_wood: "/images/covers/the-lion-the-witch-and-the-wardrobe.jpg",
    stone_table_hilltop: "/images/covers/the-lion-the-witch-and-the-wardrobe.jpg",
    default: "/images/covers/the-lion-the-witch-and-the-wardrobe.jpg"
  },
  'the-road-to-serfdom': {
    courthouse_rotunda: "/images/covers/the-road-to-serfdom.jpg",
    european_crossroads_dawn: "/images/covers/the-road-to-serfdom.jpg",
    london_wartime_study: "/images/covers/the-road-to-serfdom.jpg",
    vienna_archive_salon: "/images/covers/the-road-to-serfdom.jpg",
    whitehall_planning_hall: "/images/covers/the-road-to-serfdom.jpg",
    default: "/images/covers/the-road-to-serfdom.jpg"
  },
  'blood-meridian': {
    colorado_river_crossing: "/images/covers/blood-meridian.jpg",
    desert_alkali_horizon: "/images/covers/blood-meridian.jpg",
    fort_griffin_saloon: "/images/covers/blood-meridian.jpg",
    malpais_volcanic_camp: "/images/covers/blood-meridian.jpg",
    nacogdoches_revival_tent: "/images/covers/blood-meridian.jpg",
    default: "/images/covers/blood-meridian.jpg"
  },
  'the-handmaids-tale': {
    black_van_twilight: "/images/covers/the-handmaids-tale.jpg",
    brick_avenue_market: "/images/covers/the-handmaids-tale.jpg",
    commander_book_study: "/images/covers/the-handmaids-tale.jpg",
    gilead_walled_garden: "/images/covers/the-handmaids-tale.jpg",
    red_center_gymnasium: "/images/covers/the-handmaids-tale.jpg",
    default: "/images/covers/the-handmaids-tale.jpg"
  },
  'philosophical-investigations': {
    autumn_college_quad: "/images/covers/philosophical-investigations.jpg",
    cam_river_footpath: "/images/covers/philosophical-investigations.jpg",
    cambridge_whewell_room: "/images/covers/philosophical-investigations.jpg",
    seminar_chalkboard_hall: "/images/covers/philosophical-investigations.jpg",
    stone_mason_yard: "/images/covers/philosophical-investigations.jpg",
    default: "/images/covers/philosophical-investigations.jpg"
  },
  'a-theory-of-justice': {
    civic_assembly_hall: "/images/covers/a-theory-of-justice.jpg",
    commons_courtyard_dusk: "/images/covers/a-theory-of-justice.jpg",
    constitutional_library: "/images/covers/a-theory-of-justice.jpg",
    harvard_emerson_study: "/images/covers/a-theory-of-justice.jpg",
    veil_rotunda_chamber: "/images/covers/a-theory-of-justice.jpg",
    default: "/images/covers/a-theory-of-justice.jpg"
  },
  'dream-of-the-red-chamber': {
    bamboo_poetry_courtyard: "/images/covers/dream-of-the-red-chamber.jpg",
    celestial_illusion_realm: "/images/covers/dream-of-the-red-chamber.jpg",
    crimson_mansion_hall: "/images/covers/dream-of-the-red-chamber.jpg",
    imperial_garden_pavilion: "/images/covers/dream-of-the-red-chamber.jpg",
    winter_plum_veranda: "/images/covers/dream-of-the-red-chamber.jpg",
    default: "/images/covers/dream-of-the-red-chamber.jpg"
  },
  'the-mahabharata': {
    hastinapura_court_hall: "/images/covers/the-mahabharata.jpg",
    himalayan_celestial_ascent: "/images/covers/the-mahabharata.jpg",
    indraprastha_palace_pavilion: "/images/covers/the-mahabharata.jpg",
    kurukshetra_battlefield_dawn: "/images/covers/the-mahabharata.jpg",
    sacred_forest_hermitage: "/images/covers/the-mahabharata.jpg",
    default: "/images/covers/the-mahabharata.jpg"
  },
  'the-ramayana': {
    ayodhya_golden_palace: "/images/covers/the-ramayana.jpg",
    dandaka_forest_exile: "/images/covers/the-ramayana.jpg",
    kishkindha_mountain_grove: "/images/covers/the-ramayana.jpg",
    lanka_ashoka_citadel: "/images/covers/the-ramayana.jpg",
    ocean_causeway_battlefield: "/images/covers/the-ramayana.jpg",
    default: "/images/covers/the-ramayana.jpg"
  },
  'beowulf': {
    dragon_barrow_cliff: "/images/covers/beowulf.jpg",
    geatland_funeral_headland: "/images/covers/beowulf.jpg",
    haunted_fen_mere: "/images/covers/beowulf.jpg",
    heorot_mead_hall: "/images/covers/beowulf.jpg",
    stormy_north_sea: "/images/covers/beowulf.jpg",
    default: "/images/covers/beowulf.jpg"
  },
  'the-shahnameh': {
    alborz_simurgh_peaks: "/images/covers/the-shahnameh.jpg",
    mazandaran_demon_wilderness: "/images/covers/the-shahnameh.jpg",
    persepolis_turquoise_court: "/images/covers/the-shahnameh.jpg",
    samangan_moonlit_garden: "/images/covers/the-shahnameh.jpg",
    turan_steppe_battlefield: "/images/covers/the-shahnameh.jpg",
    default: "/images/covers/the-shahnameh.jpg"
  },
  'ethics': {
    amsterdam_lens_workshop: "/images/covers/ethics.jpg",
    geometric_study_table: "/images/covers/ethics.jpg",
    hague_candlelit_library: "/images/covers/ethics.jpg",
    rijnsburg_cottage_garden: "/images/covers/ethics.jpg",
    starlit_canal_sky: "/images/covers/ethics.jpg",
    default: "/images/covers/ethics.jpg"
  },
  'meditations-on-first-philosophy': {
    candlelit_wax_desk: "/images/covers/meditations-on-first-philosophy.jpg",
    dutch_cloister_courtyard: "/images/covers/meditations-on-first-philosophy.jpg",
    sorbonne_theology_hall: "/images/covers/meditations-on-first-philosophy.jpg",
    starlit_observatory_window: "/images/covers/meditations-on-first-philosophy.jpg",
    winter_hearth_study: "/images/covers/meditations-on-first-philosophy.jpg",
    default: "/images/covers/meditations-on-first-philosophy.jpg"
  },
  'an-enquiry-concerning-human-understanding': {
    candlelit_archive_library: "/images/covers/an-enquiry-concerning-human-understanding.jpg",
    edinburgh_georgian_study: "/images/covers/an-enquiry-concerning-human-understanding.jpg",
    emerald_baize_table: "/images/covers/an-enquiry-concerning-human-understanding.jpg",
    parisian_garden_walk: "/images/covers/an-enquiry-concerning-human-understanding.jpg",
    scottish_enlightenment_salon: "/images/covers/an-enquiry-concerning-human-understanding.jpg",
    default: "/images/covers/an-enquiry-concerning-human-understanding.jpg"
  },
  'being-and-time': {
    black_forest_carpenter_shop: "/images/covers/being-and-time.jpg",
    marburg_seminar_hall: "/images/covers/being-and-time.jpg",
    misty_pine_footpath: "/images/covers/being-and-time.jpg",
    todtnauberg_mountain_hut: "/images/covers/being-and-time.jpg",
    twilight_clearing_ridge: "/images/covers/being-and-time.jpg",
    default: "/images/covers/being-and-time.jpg"
  },
  'the-federalist-papers': {
    atlantic_harbor_dusk: "/images/covers/the-federalist-papers.jpg",
    candlelit_federal_desk: "/images/covers/the-federalist-papers.jpg",
    new_york_printing_house: "/images/covers/the-federalist-papers.jpg",
    philadelphia_assembly_hall: "/images/covers/the-federalist-papers.jpg",
    potomac_library_study: "/images/covers/the-federalist-papers.jpg",
    default: "/images/covers/the-federalist-papers.jpg"
  },
  'the-souls-of-black-folk': {
    atlanta_university_study: "/images/covers/the-souls-of-black-folk.jpg",
    black_belt_cotton_valley: "/images/covers/the-souls-of-black-folk.jpg",
    georgia_red_clay_ridge: "/images/covers/the-souls-of-black-folk.jpg",
    southern_chapel_twilight: "/images/covers/the-souls-of-black-folk.jpg",
    tennessee_hill_schoolhouse: "/images/covers/the-souls-of-black-folk.jpg",
    default: "/images/covers/the-souls-of-black-folk.jpg"
  },
  'the-autobiography-of-malcolm-x': {
    harlem_jazz_avenue: "/images/covers/the-autobiography-of-malcolm-x.jpg",
    harlem_lecture_hall: "/images/covers/the-autobiography-of-malcolm-x.jpg",
    mecca_courtyard_dawn: "/images/covers/the-autobiography-of-malcolm-x.jpg",
    midwest_winter_homestead: "/images/covers/the-autobiography-of-malcolm-x.jpg",
    norfolk_prison_library: "/images/covers/the-autobiography-of-malcolm-x.jpg",
    default: "/images/covers/the-autobiography-of-malcolm-x.jpg"
  },
  'henry-iv-part-1': {
    boars_head_tavern: "/images/covers/henry-iv-part-1.jpg",
    gadshill_misty_road: "/images/covers/henry-iv-part-1.jpg",
    rebel_stronghold_hall: "/images/covers/henry-iv-part-1.jpg",
    shrewsbury_battlefield: "/images/covers/henry-iv-part-1.jpg",
    westminster_royal_court: "/images/covers/henry-iv-part-1.jpg",
    default: "/images/covers/henry-iv-part-1.jpg"
  },
  'henry-v': {
    agincourt_camp_field: "/images/covers/henry-v.jpg",
    eastcheap_tavern_street: "/images/covers/henry-v.jpg",
    english_royal_court: "/images/covers/henry-v.jpg",
    french_palace_court: "/images/covers/henry-v.jpg",
    harfleur_siege_walls: "/images/covers/henry-v.jpg",
    default: "/images/covers/henry-v.jpg"
  },
  'the-savage-detectives': {
    font_family_courtyard: "/images/covers/the-savage-detectives.jpg",
    mexico_city_cafe: "/images/covers/the-savage-detectives.jpg",
    salvatierra_study: "/images/covers/the-savage-detectives.jpg",
    sonora_desert_highway: "/images/covers/the-savage-detectives.jpg",
    villaviciosa_plaza: "/images/covers/the-savage-detectives.jpg",
    default: "/images/covers/the-savage-detectives.jpg"
  },
  'the-remains-of-the-day': {
    darlington_banquet_hall: "/images/covers/the-remains-of-the-day.jpg",
    darlington_pantry: "/images/covers/the-remains-of-the-day.jpg",
    darlington_study: "/images/covers/the-remains-of-the-day.jpg",
    west_country_lane: "/images/covers/the-remains-of-the-day.jpg",
    weymouth_pier_dusk: "/images/covers/the-remains-of-the-day.jpg",
    default: "/images/covers/the-remains-of-the-day.jpg"
  },
  'never-let-me-go': {
    hailsham_grounds: "/images/covers/never-let-me-go.jpg",
    madame_parlor: "/images/covers/never-let-me-go.jpg",
    norfolk_marsh_boat: "/images/covers/never-let-me-go.jpg",
    recovery_room: "/images/covers/never-let-me-go.jpg",
    winter_cottages: "/images/covers/never-let-me-go.jpg",
    default: "/images/covers/never-let-me-go.jpg"
  },
  'atonement': {
    balham_flat_parlor: "/images/covers/atonement.jpg",
    dunkirk_retreat_road: "/images/covers/atonement.jpg",
    london_hospital_ward: "/images/covers/atonement.jpg",
    tallis_estate_library: "/images/covers/atonement.jpg",
    tallis_garden_fountain: "/images/covers/atonement.jpg",
    default: "/images/covers/atonement.jpg"
  },
  'rebecca': {
    cornish_cove_boathouse: "/images/covers/rebecca.jpg",
    manderley_great_hall: "/images/covers/rebecca.jpg",
    manderley_morning_room: "/images/covers/rebecca.jpg",
    manderley_rhododendron_drive: "/images/covers/rebecca.jpg",
    west_wing_bedroom: "/images/covers/rebecca.jpg",
    default: "/images/covers/rebecca.jpg"
  },
  'brideshead-revisited': {
    atlantic_liner_deck: "/images/covers/brideshead-revisited.jpg",
    brideshead_chapel: "/images/covers/brideshead-revisited.jpg",
    brideshead_fountain_terrace: "/images/covers/brideshead-revisited.jpg",
    oxford_quadrangle: "/images/covers/brideshead-revisited.jpg",
    venetian_canal_palace: "/images/covers/brideshead-revisited.jpg",
    default: "/images/covers/brideshead-revisited.jpg"
  },
  'the-secret-history': {
    hampden_campus_quad: "/images/covers/the-secret-history.jpg",
    hampden_classics_seminar: "/images/covers/the-secret-history.jpg",
    snowy_vermont_ravine: "/images/covers/the-secret-history.jpg",
    vermont_country_house: "/images/covers/the-secret-history.jpg",
    vermont_motel_room: "/images/covers/the-secret-history.jpg",
    default: "/images/covers/the-secret-history.jpg"
  },
  'the-confessions-of-jean-jacques-rousseau': {
    charmettes_garden: "/images/covers/the-confessions-of-jean-jacques-rousseau.jpg",
    geneva_watchmaker_home: "/images/covers/the-confessions-of-jean-jacques-rousseau.jpg",
    lakeside_hermitage: "/images/covers/the-confessions-of-jean-jacques-rousseau.jpg",
    paris_salon_study: "/images/covers/the-confessions-of-jean-jacques-rousseau.jpg",
    savoy_country_road: "/images/covers/the-confessions-of-jean-jacques-rousseau.jpg",
    default: "/images/covers/the-confessions-of-jean-jacques-rousseau.jpg"
  },
  'doctor-zhivago': {
    field_hospital_front: "/images/covers/doctor-zhivago.jpg",
    moscow_winter_street: "/images/covers/doctor-zhivago.jpg",
    ural_railway_station: "/images/covers/doctor-zhivago.jpg",
    varykino_snowbound_house: "/images/covers/doctor-zhivago.jpg",
    yuriatin_reading_room: "/images/covers/doctor-zhivago.jpg",
    default: "/images/covers/doctor-zhivago.jpg"
  },
  'the-leopard': {
    donnafugata_palace_hall: "/images/covers/the-leopard.jpg",
    observatory_star_balcony: "/images/covers/the-leopard.jpg",
    palermo_villa_terrace: "/images/covers/the-leopard.jpg",
    ponteleone_ballroom: "/images/covers/the-leopard.jpg",
    sicilian_olive_hills: "/images/covers/the-leopard.jpg",
    default: "/images/covers/the-leopard.jpg"
  },
  'charlottes-web': {
    arable_farmhouse_kitchen: "/images/covers/charlottes-web.jpg",
    autumn_barn_rafters: "/images/covers/charlottes-web.jpg",
    county_fair_midway: "/images/covers/charlottes-web.jpg",
    meadow_brook_orchard: "/images/covers/charlottes-web.jpg",
    zuckerman_barn_cellar: "/images/covers/charlottes-web.jpg",
    default: "/images/covers/charlottes-web.jpg"
  },
  '2666': {
    baltic_seashore_village: "/images/covers/2666.jpg",
    european_university_colloquium: "/images/covers/2666.jpg",
    newsroom_late_desk: "/images/covers/2666.jpg",
    santa_teresa_courtyard: "/images/covers/2666.jpg",
    sonoran_desert_highway: "/images/covers/2666.jpg",
    default: "/images/covers/2666.jpg"
  },
  'the-unbearable-lightness-of-being': {
    bohemian_country_inn: "/images/covers/the-unbearable-lightness-of-being.jpg",
    geneva_studio_atelier: "/images/covers/the-unbearable-lightness-of-being.jpg",
    prague_apartment_window: "/images/covers/the-unbearable-lightness-of-being.jpg",
    prague_charles_bridge: "/images/covers/the-unbearable-lightness-of-being.jpg",
    zurich_lakeside_street: "/images/covers/the-unbearable-lightness-of-being.jpg",
    default: "/images/covers/the-unbearable-lightness-of-being.jpg"
  },
  'love-in-the-time-of-cholera': {
    caribbean_plaza_park: "/images/covers/love-in-the-time-of-cholera.jpg",
    colonial_courtyard_mansion: "/images/covers/love-in-the-time-of-cholera.jpg",
    magdalena_riverboat_deck: "/images/covers/love-in-the-time-of-cholera.jpg",
    river_company_wharf: "/images/covers/love-in-the-time-of-cholera.jpg",
    telegraph_office_veranda: "/images/covers/love-in-the-time-of-cholera.jpg",
    default: "/images/covers/love-in-the-time-of-cholera.jpg"
  },
  'speak-memory': {
    atlantic_harbor_pier: "/images/covers/speak-memory.jpg",
    berlin_emigre_study: "/images/covers/speak-memory.jpg",
    cambridge_courtyard: "/images/covers/speak-memory.jpg",
    st_petersburg_house: "/images/covers/speak-memory.jpg",
    vyra_birch_park: "/images/covers/speak-memory.jpg",
    default: "/images/covers/speak-memory.jpg"
  },
  'foundation': {
    imperial_tribunal_hall: "/images/covers/foundation.jpg",
    korellian_trade_deck: "/images/covers/foundation.jpg",
    terminus_council_chamber: "/images/covers/foundation.jpg",
    terminus_time_vault: "/images/covers/foundation.jpg",
    trantor_imperial_dome: "/images/covers/foundation.jpg",
    default: "/images/covers/foundation.jpg"
  },
  'the-dispossessed': {
    abbenay_syndicate_room: "/images/covers/the-dispossessed.jpg",
    anarres_spaceport_wall: "/images/covers/the-dispossessed.jpg",
    nio_esseia_backstreet: "/images/covers/the-dispossessed.jpg",
    terran_embassy_sanctuary: "/images/covers/the-dispossessed.jpg",
    urras_university_garden: "/images/covers/the-dispossessed.jpg",
    default: "/images/covers/the-dispossessed.jpg"
  },
  'neuromancer': {
    chiba_rain_alley: "/images/covers/neuromancer.jpg",
    cyberspace_matrix_grid: "/images/covers/neuromancer.jpg",
    freeside_orbital_spindle: "/images/covers/neuromancer.jpg",
    sprawl_loft_hideout: "/images/covers/neuromancer.jpg",
    villa_straylight_core: "/images/covers/neuromancer.jpg",
    default: "/images/covers/neuromancer.jpg"
  },
  'childhoods-end': {
    earth_final_horizon: "/images/covers/childhoods-end.jpg",
    new_athens_terrace: "/images/covers/childhoods-end.jpg",
    overlord_conference_chamber: "/images/covers/childhoods-end.jpg",
    overlord_homeworld_vista: "/images/covers/childhoods-end.jpg",
    silver_ships_skyline: "/images/covers/childhoods-end.jpg",
    default: "/images/covers/childhoods-end.jpg"
  },
  'solaris': {
    kelvin_cabin_porthole: "/images/covers/solaris.jpg",
    neutrino_laboratory_bay: "/images/covers/solaris.jpg",
    solaris_shoreline_mimoid: "/images/covers/solaris.jpg",
    solaris_station_dome: "/images/covers/solaris.jpg",
    station_archive_library: "/images/covers/solaris.jpg",
    default: "/images/covers/solaris.jpg"
  },
  'the-elements-of-style': {
    autumn_campus_quad: "/images/covers/the-elements-of-style.jpg",
    cornell_study_desk: "/images/covers/the-elements-of-style.jpg",
    editorial_proof_desk: "/images/covers/the-elements-of-style.jpg",
    goldwin_smith_lecture_hall: "/images/covers/the-elements-of-style.jpg",
    university_library_stacks: "/images/covers/the-elements-of-style.jpg",
    default: "/images/covers/the-elements-of-style.jpg"
  },
  'the-dream-of-a-ridiculous-man': {
    aegean_paradise_shore: "/images/covers/the-dream-of-a-ridiculous-man.jpg",
    candlelit_garret_room: "/images/covers/the-dream-of-a-ridiculous-man.jpg",
    petersburg_rainy_street: "/images/covers/the-dream-of-a-ridiculous-man.jpg",
    starlit_cosmic_void: "/images/covers/the-dream-of-a-ridiculous-man.jpg",
    twilight_city_square: "/images/covers/the-dream-of-a-ridiculous-man.jpg",
    default: "/images/covers/the-dream-of-a-ridiculous-man.jpg"
  },
  'the-rebel': {
    artist_atelier_provence: "/images/covers/the-rebel.jpg",
    mediterranean_cliff_ruins: "/images/covers/the-rebel.jpg",
    paris_editorial_study: "/images/covers/the-rebel.jpg",
    revolutionary_tribunal_hall: "/images/covers/the-rebel.jpg",
    twilight_coastal_terrace: "/images/covers/the-rebel.jpg",
    default: "/images/covers/the-rebel.jpg"
  },
  'eichmann-in-jerusalem': {
    historical_archives_room: "/images/covers/eichmann-in-jerusalem.jpg",
    jerusalem_courtroom_hall: "/images/covers/eichmann-in-jerusalem.jpg",
    limestone_courtyard_dusk: "/images/covers/eichmann-in-jerusalem.jpg",
    new_york_study_desk: "/images/covers/eichmann-in-jerusalem.jpg",
    press_gallery_balcony: "/images/covers/eichmann-in-jerusalem.jpg",
    default: "/images/covers/eichmann-in-jerusalem.jpg"
  },
  'the-human-condition': {
    artisan_stone_workshop: "/images/covers/the-human-condition.jpg",
    greek_agora_colonnade: "/images/covers/the-human-condition.jpg",
    harvest_field_hearth: "/images/covers/the-human-condition.jpg",
    modern_civic_plaza: "/images/covers/the-human-condition.jpg",
    observatory_starlit_dome: "/images/covers/the-human-condition.jpg",
    default: "/images/covers/the-human-condition.jpg"
  },
  'the-winters-tale': {
    bohemia_shepherd_meadow: "/images/covers/the-winters-tale.jpg",
    bohemia_stormy_coast: "/images/covers/the-winters-tale.jpg",
    paulina_statue_gallery: "/images/covers/the-winters-tale.jpg",
    royal_palace_chamber: "/images/covers/the-winters-tale.jpg",
    sicilia_prison_court: "/images/covers/the-winters-tale.jpg",
    default: "/images/covers/the-winters-tale.jpg"
  },
  'measure-for-measure': {
    mariana_moated_grange: "/images/covers/measure-for-measure.jpg",
    vienna_city_gates: "/images/covers/measure-for-measure.jpg",
    vienna_cobbled_street: "/images/covers/measure-for-measure.jpg",
    vienna_ducal_chamber: "/images/covers/measure-for-measure.jpg",
    vienna_stone_prison: "/images/covers/measure-for-measure.jpg",
    default: "/images/covers/measure-for-measure.jpg"
  },
  'the-taming-of-the-shrew': {
    baptista_villa_hall: "/images/covers/the-taming-of-the-shrew.jpg",
    english_tavern_manor: "/images/covers/the-taming-of-the-shrew.jpg",
    lucentio_banquet_hall: "/images/covers/the-taming-of-the-shrew.jpg",
    padua_sunlit_piazza: "/images/covers/the-taming-of-the-shrew.jpg",
    petruchio_country_house: "/images/covers/the-taming-of-the-shrew.jpg",
    default: "/images/covers/the-taming-of-the-shrew.jpg"
  },
  'richard-ii': {
    coventry_tourney_lists: "/images/covers/richard-ii.jpg",
    ely_house_chamber: "/images/covers/richard-ii.jpg",
    pomfret_castle_dungeon: "/images/covers/richard-ii.jpg",
    welsh_coast_and_flint: "/images/covers/richard-ii.jpg",
    westminster_royal_hall: "/images/covers/richard-ii.jpg",
    default: "/images/covers/richard-ii.jpg"
  },
  'henry-iv-part-2': {
    eastcheap_tavern_lanes: "/images/covers/henry-iv-part-2.jpg",
    gaultree_forest_parley: "/images/covers/henry-iv-part-2.jpg",
    gloucestershire_orchard: "/images/covers/henry-iv-part-2.jpg",
    westminster_jerusalem_chamber: "/images/covers/henry-iv-part-2.jpg",
    yorkshire_rebel_camp: "/images/covers/henry-iv-part-2.jpg",
    default: "/images/covers/henry-iv-part-2.jpg"
  },
  'troilus-and-cressida': {
    achilles_war_pavilion: "/images/covers/troilus-and-cressida.jpg",
    grecian_command_camp: "/images/covers/troilus-and-cressida.jpg",
    pandarus_house_and_orchard: "/images/covers/troilus-and-cressida.jpg",
    priam_royal_palace: "/images/covers/troilus-and-cressida.jpg",
    trojan_walls_and_plain: "/images/covers/troilus-and-cressida.jpg",
    default: "/images/covers/troilus-and-cressida.jpg"
  },
  'richard-iii': {
    bosworth_field_camp: "/images/covers/richard-iii.jpg",
    london_street_procession: "/images/covers/richard-iii.jpg",
    pomfret_and_salisbury: "/images/covers/richard-iii.jpg",
    tower_of_london: "/images/covers/richard-iii.jpg",
    westminster_royal_palace: "/images/covers/richard-iii.jpg",
    default: "/images/covers/richard-iii.jpg"
  },
  'antony-and-cleopatra': {
    actium_and_egypt_camp: "/images/covers/antony-and-cleopatra.jpg",
    alexandria_palace_hall: "/images/covers/antony-and-cleopatra.jpg",
    cleopatra_monument_tomb: "/images/covers/antony-and-cleopatra.jpg",
    misenum_galley_shore: "/images/covers/antony-and-cleopatra.jpg",
    roman_council_chamber: "/images/covers/antony-and-cleopatra.jpg",
    default: "/images/covers/antony-and-cleopatra.jpg"
  },
  'coriolanus': {
    antium_aufidius_hall: "/images/covers/coriolanus.jpg",
    corioles_battlefield: "/images/covers/coriolanus.jpg",
    roman_capitol_house: "/images/covers/coriolanus.jpg",
    rome_forum_streets: "/images/covers/coriolanus.jpg",
    volscian_camp_before_rome: "/images/covers/coriolanus.jpg",
    default: "/images/covers/coriolanus.jpg"
  },
  'cymbeline': {
    cymbeline_palace_court: "/images/covers/cymbeline.jpg",
    imogen_bedchamber: "/images/covers/cymbeline.jpg",
    milford_battlefield_camp: "/images/covers/cymbeline.jpg",
    philario_roman_house: "/images/covers/cymbeline.jpg",
    welsh_mountain_cave: "/images/covers/cymbeline.jpg",
    default: "/images/covers/cymbeline.jpg"
  },
  'the-comedy-of-errors': {
    duke_palace_hall: "/images/covers/the-comedy-of-errors.jpg",
    ephesus_abbey_gates: "/images/covers/the-comedy-of-errors.jpg",
    ephesus_harbour_mart: "/images/covers/the-comedy-of-errors.jpg",
    goldsmith_street_square: "/images/covers/the-comedy-of-errors.jpg",
    phoenix_house_courtyard: "/images/covers/the-comedy-of-errors.jpg",
    default: "/images/covers/the-comedy-of-errors.jpg"
  },
  'loves-labours-lost': {
    bower_of_hidden_sonnets: "/images/covers/loves-labours-lost.jpg",
    navarre_royal_park: "/images/covers/loves-labours-lost.jpg",
    princess_pavilion_lawn: "/images/covers/loves-labours-lost.jpg",
    twilight_masque_terrace: "/images/covers/loves-labours-lost.jpg",
    woodland_hunting_glade: "/images/covers/loves-labours-lost.jpg",
    default: "/images/covers/loves-labours-lost.jpg"
  },
  'titus-andronicus': {
    dark_roman_forest: "/images/covers/titus-andronicus.jpg",
    gothic_camp_near_rome: "/images/covers/titus-andronicus.jpg",
    imperial_palace_rome: "/images/covers/titus-andronicus.jpg",
    roman_capitol_forum: "/images/covers/titus-andronicus.jpg",
    titus_house_and_garden: "/images/covers/titus-andronicus.jpg",
    default: "/images/covers/titus-andronicus.jpg"
  },
  'timon-of-athens': {
    athenian_patrician_house: "/images/covers/timon-of-athens.jpg",
    athens_city_walls: "/images/covers/timon-of-athens.jpg",
    athens_senate_and_square: "/images/covers/timon-of-athens.jpg",
    seashore_woods_and_cave: "/images/covers/timon-of-athens.jpg",
    timon_athenian_hall: "/images/covers/timon-of-athens.jpg",
    default: "/images/covers/timon-of-athens.jpg"
  },
  'pericles-prince-of-tyre': {
    ephesus_temple_of_diana: "/images/covers/pericles-prince-of-tyre.jpg",
    mytilene_harbor_and_streets: "/images/covers/pericles-prince-of-tyre.jpg",
    palaces_of_antioch_and_tyre: "/images/covers/pericles-prince-of-tyre.jpg",
    pentapolis_shore_and_court: "/images/covers/pericles-prince-of-tyre.jpg",
    stormy_mediterranean_ship: "/images/covers/pericles-prince-of-tyre.jpg",
    default: "/images/covers/pericles-prince-of-tyre.jpg"
  },
  'the-merry-wives-of-windsor': {
    fords_tudor_parlor: "/images/covers/the-merry-wives-of-windsor.jpg",
    garter_inn_tavern: "/images/covers/the-merry-wives-of-windsor.jpg",
    windsor_great_park: "/images/covers/the-merry-wives-of-windsor.jpg",
    windsor_meadow_field: "/images/covers/the-merry-wives-of-windsor.jpg",
    windsor_town_street: "/images/covers/the-merry-wives-of-windsor.jpg",
    default: "/images/covers/the-merry-wives-of-windsor.jpg"
  },
  'king-john': {
    angiers_city_walls: "/images/covers/king-john.jpg",
    french_royal_pavilion: "/images/covers/king-john.jpg",
    northampton_castle_dungeon: "/images/covers/king-john.jpg",
    northampton_throne_hall: "/images/covers/king-john.jpg",
    swinstead_abbey_orchard: "/images/covers/king-john.jpg",
    default: "/images/covers/king-john.jpg"
  },
  'alls-well-that-ends-well': {
    florence_ducal_square: "/images/covers/alls-well-that-ends-well.jpg",
    florentine_military_camp: "/images/covers/alls-well-that-ends-well.jpg",
    paris_royal_court: "/images/covers/alls-well-that-ends-well.jpg",
    rossillon_palace_hall: "/images/covers/alls-well-that-ends-well.jpg",
    widows_florentine_house: "/images/covers/alls-well-that-ends-well.jpg",
    default: "/images/covers/alls-well-that-ends-well.jpg"
  },
  'venus-and-adonis': {
    crimson_anemone_clearing: "/images/covers/venus-and-adonis.jpg",
    meadow_pasture_copse: "/images/covers/venus-and-adonis.jpg",
    misty_myrtle_grove: "/images/covers/venus-and-adonis.jpg",
    sunlit_primrose_glade: "/images/covers/venus-and-adonis.jpg",
    twilight_forest_bank: "/images/covers/venus-and-adonis.jpg",
    default: "/images/covers/venus-and-adonis.jpg"
  },
  'the-rape-of-lucrece': {
    candlelit_roman_chamber: "/images/covers/the-rape-of-lucrece.jpg",
    collatium_mourning_atrium: "/images/covers/the-rape-of-lucrece.jpg",
    collatium_torchlit_hall: "/images/covers/the-rape-of-lucrece.jpg",
    midnight_marble_corridor: "/images/covers/the-rape-of-lucrece.jpg",
    painted_troy_gallery: "/images/covers/the-rape-of-lucrece.jpg",
    default: "/images/covers/the-rape-of-lucrece.jpg"
  },
  'little-dorrit': {
    alpine_palazzo_venice: "/images/covers/little-dorrit.jpg",
    bleeding_heart_yard: "/images/covers/little-dorrit.jpg",
    circumlocution_office: "/images/covers/little-dorrit.jpg",
    clennam_london_house: "/images/covers/little-dorrit.jpg",
    marshalsea_courtyard: "/images/covers/little-dorrit.jpg",
    default: "/images/covers/little-dorrit.jpg"
  },
  'hard-times': {
    bounderby_bank_mansion: "/images/covers/hard-times.jpg",
    coketown_cotton_mills: "/images/covers/hard-times.jpg",
    coketown_schoolroom: "/images/covers/hard-times.jpg",
    slearys_circus_tent: "/images/covers/hard-times.jpg",
    stone_lodge_parlour: "/images/covers/hard-times.jpg",
    default: "/images/covers/hard-times.jpg"
  },
  'our-mutual-friend': {
    boffins_bower_mounds: "/images/covers/our-mutual-friend.jpg",
    river_lock_meadow: "/images/covers/our-mutual-friend.jpg",
    six_jolly_fellowship_porters: "/images/covers/our-mutual-friend.jpg",
    thames_night_river: "/images/covers/our-mutual-friend.jpg",
    veneerings_london_salon: "/images/covers/our-mutual-friend.jpg",
    default: "/images/covers/our-mutual-friend.jpg"
  },
  'the-pickwick-papers': {
    dingley_dell_manor: "/images/covers/the-pickwick-papers.jpg",
    english_country_road: "/images/covers/the-pickwick-papers.jpg",
    fleet_debtors_prison: "/images/covers/the-pickwick-papers.jpg",
    guildhall_courtroom: "/images/covers/the-pickwick-papers.jpg",
    london_coaching_inn: "/images/covers/the-pickwick-papers.jpg",
    default: "/images/covers/the-pickwick-papers.jpg"
  },
  'nicholas-nickleby': {
    cheeryble_city_square: "/images/covers/nicholas-nickleby.jpg",
    dotheboys_hall_yorkshire: "/images/covers/nicholas-nickleby.jpg",
    london_counting_house: "/images/covers/nicholas-nickleby.jpg",
    portsmouth_theatre_stage: "/images/covers/nicholas-nickleby.jpg",
    west_end_drawing_room: "/images/covers/nicholas-nickleby.jpg",
    default: "/images/covers/nicholas-nickleby.jpg"
  },
  'the-cossacks': {
    caucasus_pheasant_forest: "/images/covers/the-cossacks.jpg",
    moscow_winter_posthouse: "/images/covers/the-cossacks.jpg",
    terek_cossack_stanitsa: "/images/covers/the-cossacks.jpg",
    terek_frontier_outpost: "/images/covers/the-cossacks.jpg",
    vineyard_harvest_lane: "/images/covers/the-cossacks.jpg",
    default: "/images/covers/the-cossacks.jpg"
  },
  'the-house-of-the-dead': {
    convict_winter_barracks: "/images/covers/the-house-of-the-dead.jpg",
    irtysh_river_worksite: "/images/covers/the-house-of-the-dead.jpg",
    prison_hospital_ward: "/images/covers/the-house-of-the-dead.jpg",
    siberian_prison_courtyard: "/images/covers/the-house-of-the-dead.jpg",
    steaming_prison_bathhouse: "/images/covers/the-house-of-the-dead.jpg",
    default: "/images/covers/the-house-of-the-dead.jpg"
  },
  'the-kingdom-of-god-is-within-you': {
    imperial_barracks_square: "/images/covers/the-kingdom-of-god-is-within-you.jpg",
    moscow_cathedral_nave: "/images/covers/the-kingdom-of-god-is-within-you.jpg",
    peasant_village_crossroads: "/images/covers/the-kingdom-of-god-is-within-you.jpg",
    russian_birch_countryside: "/images/covers/the-kingdom-of-god-is-within-you.jpg",
    yasnaya_polyana_study: "/images/covers/the-kingdom-of-god-is-within-you.jpg",
    default: "/images/covers/the-kingdom-of-god-is-within-you.jpg"
  },
  'poor-folk': {
    barbara_attic_chamber: "/images/covers/poor-folk.jpg",
    chancery_copying_office: "/images/covers/poor-folk.jpg",
    makar_kitchen_alcove: "/images/covers/poor-folk.jpg",
    neva_island_promenade: "/images/covers/poor-folk.jpg",
    petersburg_tenement_courtyard: "/images/covers/poor-folk.jpg",
    default: "/images/covers/poor-folk.jpg"
  },
  'the-gambler': {
    grand_hotel_suite: "/images/covers/the-gambler.jpg",
    parisian_boulevard_salon: "/images/covers/the-gambler.jpg",
    roulettenberg_casino_hall: "/images/covers/the-gambler.jpg",
    schlangenberg_mountain_path: "/images/covers/the-gambler.jpg",
    spa_promenade_gardens: "/images/covers/the-gambler.jpg",
    default: "/images/covers/the-gambler.jpg"
  },
  'in-our-time': {
    big_two_hearted_river: "/images/covers/in-our-time.jpg",
    european_front_road: "/images/covers/in-our-time.jpg",
    italian_rain_hotel: "/images/covers/in-our-time.jpg",
    michigan_pine_lake: "/images/covers/in-our-time.jpg",
    spanish_bullring_sand: "/images/covers/in-our-time.jpg",
    default: "/images/covers/in-our-time.jpg"
  },
  'men-without-women': {
    alpine_valley_inn: "/images/covers/men-without-women.jpg",
    ebro_railway_station: "/images/covers/men-without-women.jpg",
    madrid_bullring_night: "/images/covers/men-without-women.jpg",
    milan_autumn_clinic: "/images/covers/men-without-women.jpg",
    summit_night_diner: "/images/covers/men-without-women.jpg",
    default: "/images/covers/men-without-women.jpg"
  },
  'in-the-penal-colony': {
    arid_valley_court: "/images/covers/in-the-penal-colony.jpg",
    brass_clockwork_dais: "/images/covers/in-the-penal-colony.jpg",
    colonial_steamer_quay: "/images/covers/in-the-penal-colony.jpg",
    commandant_veranda: "/images/covers/in-the-penal-colony.jpg",
    harbor_teahouse_interior: "/images/covers/in-the-penal-colony.jpg",
    default: "/images/covers/in-the-penal-colony.jpg"
  },
  'amerika': {
    city_balcony_tenement: "/images/covers/amerika.jpg",
    hotel_occidental_lobby: "/images/covers/amerika.jpg",
    manhattan_senator_balcony: "/images/covers/amerika.jpg",
    new_york_harbor_ship: "/images/covers/amerika.jpg",
    oklahoma_theatre_pavilion: "/images/covers/amerika.jpg",
    default: "/images/covers/amerika.jpg"
  },
  'a-hunger-artist': {
    circus_menagerie_lane: "/images/covers/a-hunger-artist.jpg",
    city_exhibition_hall: "/images/covers/a-hunger-artist.jpg",
    gala_banquet_stage: "/images/covers/a-hunger-artist.jpg",
    panther_lantern_alcove: "/images/covers/a-hunger-artist.jpg",
    torchlit_night_cage: "/images/covers/a-hunger-artist.jpg",
    default: "/images/covers/a-hunger-artist.jpg"
  },
  'dombey-and-son': {
    brighton_seaside: "/images/covers/dombey-and-son.jpg",
    dombey_counting_house: "/images/covers/dombey-and-son.jpg",
    dombey_mansion: "/images/covers/dombey-and-son.jpg",
    railway_viaduct: "/images/covers/dombey-and-son.jpg",
    wooden_midshipman: "/images/covers/dombey-and-son.jpg",
    default: "/images/covers/dombey-and-son.jpg"
  },
  'martin-chuzzlewit': {
    american_eden: "/images/covers/martin-chuzzlewit.jpg",
    chuzzlewit_counting_house: "/images/covers/martin-chuzzlewit.jpg",
    london_lodgings: "/images/covers/martin-chuzzlewit.jpg",
    pecksniff_parlour: "/images/covers/martin-chuzzlewit.jpg",
    wiltshire_village: "/images/covers/martin-chuzzlewit.jpg",
    default: "/images/covers/martin-chuzzlewit.jpg"
  },
  'the-old-curiosity-shop': {
    bevis_marks_office: "/images/covers/the-old-curiosity-shop.jpg",
    curiosity_shop: "/images/covers/the-old-curiosity-shop.jpg",
    english_country_road: "/images/covers/the-old-curiosity-shop.jpg",
    quilp_wharf: "/images/covers/the-old-curiosity-shop.jpg",
    village_churchyard: "/images/covers/the-old-curiosity-shop.jpg",
    default: "/images/covers/the-old-curiosity-shop.jpg"
  },
  'the-double': {
    fontanka_embankment: "/images/covers/the-double.jpg",
    ministry_chancery: "/images/covers/the-double.jpg",
    nevsky_prospect: "/images/covers/the-double.jpg",
    olsufy_ballroom: "/images/covers/the-double.jpg",
    shestilavotchny_flat: "/images/covers/the-double.jpg",
    default: "/images/covers/the-double.jpg"
  },
  'the-judgment': {
    bendemann_counting_office: "/images/covers/the-judgment.jpg",
    father_bedchamber: "/images/covers/the-judgment.jpg",
    georg_study: "/images/covers/the-judgment.jpg",
    river_bridge: "/images/covers/the-judgment.jpg",
    staircase_corridor: "/images/covers/the-judgment.jpg",
    default: "/images/covers/the-judgment.jpg"
  },
  'barnaby-rudge': {
    clerkenwell_workshop: "/images/covers/barnaby-rudge.jpg",
    london_streets_riots: "/images/covers/barnaby-rudge.jpg",
    maypole_inn_chigwell: "/images/covers/barnaby-rudge.jpg",
    newgate_prison_cells: "/images/covers/barnaby-rudge.jpg",
    the_warren_estate: "/images/covers/barnaby-rudge.jpg",
    default: "/images/covers/barnaby-rudge.jpg"
  },
  'the-mystery-of-edwin-drood': {
    cathedral_crypt_tower: "/images/covers/the-mystery-of-edwin-drood.jpg",
    cloisterham_cathedral: "/images/covers/the-mystery-of-edwin-drood.jpg",
    london_opium_den: "/images/covers/the-mystery-of-edwin-drood.jpg",
    nuns_house_garden: "/images/covers/the-mystery-of-edwin-drood.jpg",
    staple_inn_chambers: "/images/covers/the-mystery-of-edwin-drood.jpg",
    default: "/images/covers/the-mystery-of-edwin-drood.jpg"
  },
  'sketches-by-boz': {
    boarding_house_parlor: "/images/covers/sketches-by-boz.jpg",
    gaslit_london_streets: "/images/covers/sketches-by-boz.jpg",
    newgate_criminal_court: "/images/covers/sketches-by-boz.jpg",
    parish_vestry_lane: "/images/covers/sketches-by-boz.jpg",
    thames_river_gardens: "/images/covers/sketches-by-boz.jpg",
    default: "/images/covers/sketches-by-boz.jpg"
  },
  'the-second-common-reader': {
    bloomsbury_drawing_room: "/images/covers/the-second-common-reader.jpg",
    candlelit_library_archive: "/images/covers/the-second-common-reader.jpg",
    london_bookshop_window: "/images/covers/the-second-common-reader.jpg",
    sussex_garden_study: "/images/covers/the-second-common-reader.jpg",
    wessex_twilight_downs: "/images/covers/the-second-common-reader.jpg",
    default: "/images/covers/the-second-common-reader.jpg"
  },
  'father-sergius': {
    monastery_cloister: "/images/covers/father-sergius.jpg",
    pashenka_cottage: "/images/covers/father-sergius.jpg",
    petersburg_ballroom: "/images/covers/father-sergius.jpg",
    siberian_road: "/images/covers/father-sergius.jpg",
    tambov_hermitage: "/images/covers/father-sergius.jpg",
    default: "/images/covers/father-sergius.jpg"
  },
  'what-i-believe': {
    kremlin_gate: "/images/covers/what-i-believe.jpg",
    moscow_study: "/images/covers/what-i-believe.jpg",
    provincial_courthouse: "/images/covers/what-i-believe.jpg",
    russian_meadow: "/images/covers/what-i-believe.jpg",
    village_hearth: "/images/covers/what-i-believe.jpg",
    default: "/images/covers/what-i-believe.jpg"
  },
  'the-fruits-of-enlightenment': {
    grand_staircase_landing: "/images/covers/the-fruits-of-enlightenment.jpg",
    moscow_entrance_hall: "/images/covers/the-fruits-of-enlightenment.jpg",
    seance_drawing_room: "/images/covers/the-fruits-of-enlightenment.jpg",
    servants_kitchen: "/images/covers/the-fruits-of-enlightenment.jpg",
    zvezdintsef_study: "/images/covers/the-fruits-of-enlightenment.jpg",
    default: "/images/covers/the-fruits-of-enlightenment.jpg"
  },
  'a-writers-diary': {
    darovoye_birch_wood: "/images/covers/a-writers-diary.jpg",
    moscow_assembly_hall: "/images/covers/a-writers-diary.jpg",
    petersburg_courtroom: "/images/covers/a-writers-diary.jpg",
    petersburg_desk: "/images/covers/a-writers-diary.jpg",
    winter_nevsky_prospekt: "/images/covers/a-writers-diary.jpg",
    default: "/images/covers/a-writers-diary.jpg"
  },
  'winter-notes-on-summer-impressions': {
    london_crystal_palace: "/images/covers/winter-notes-on-summer-impressions.jpg",
    paris_boulevard_cafe: "/images/covers/winter-notes-on-summer-impressions.jpg",
    petersburg_winter_study: "/images/covers/winter-notes-on-summer-impressions.jpg",
    prussian_railway_carriage: "/images/covers/winter-notes-on-summer-impressions.jpg",
    whitechapel_night_alley: "/images/covers/winter-notes-on-summer-impressions.jpg",
    default: "/images/covers/winter-notes-on-summer-impressions.jpg"
  },
  'letter-to-his-father': {
    family_dining_room: "/images/covers/letter-to-his-father.jpg",
    haberdashery_warehouse: "/images/covers/letter-to-his-father.jpg",
    old_town_synagogue_lane: "/images/covers/letter-to-his-father.jpg",
    prague_balcony_night: "/images/covers/letter-to-his-father.jpg",
    schelesen_writing_table: "/images/covers/letter-to-his-father.jpg",
    default: "/images/covers/letter-to-his-father.jpg"
  },
  'a-country-doctor': {
    blizzard_carriage_road: "/images/covers/a-country-doctor.jpg",
    endless_winter_wasteland: "/images/covers/a-country-doctor.jpg",
    sickroom_candlelight: "/images/covers/a-country-doctor.jpg",
    snowbound_courtyard: "/images/covers/a-country-doctor.jpg",
    village_choir_threshold: "/images/covers/a-country-doctor.jpg",
    default: "/images/covers/a-country-doctor.jpg"
  },
  'letters-to-milena': {
    gmund_border_station: "/images/covers/letters-to-milena.jpg",
    merano_sanatorium_balcony: "/images/covers/letters-to-milena.jpg",
    prague_evening_study: "/images/covers/letters-to-milena.jpg",
    vienna_literary_cafe: "/images/covers/letters-to-milena.jpg",
    vienna_woods_pathway: "/images/covers/letters-to-milena.jpg",
    default: "/images/covers/letters-to-milena.jpg"
  },
  'the-great-wall-of-china': {
    architect_drafting_pavilion: "/images/covers/the-great-wall-of-china.jpg",
    forbidden_palace_stairway: "/images/covers/the-great-wall-of-china.jpg",
    northern_masonry_ridge: "/images/covers/the-great-wall-of-china.jpg",
    southern_river_village: "/images/covers/the-great-wall-of-china.jpg",
    twilight_courtyard_window: "/images/covers/the-great-wall-of-china.jpg",
    default: "/images/covers/the-great-wall-of-china.jpg"
  },
  'the-common-reader': {
    bloomsbury_reading_room: "/images/covers/the-common-reader.jpg",
    elizabethan_playhouse_gallery: "/images/covers/the-common-reader.jpg",
    georgian_parlour_desk: "/images/covers/the-common-reader.jpg",
    norfolk_manor_library: "/images/covers/the-common-reader.jpg",
    sussex_garden_study: "/images/covers/the-common-reader.jpg",
    default: "/images/covers/the-common-reader.jpg"
  },
  'moments-of-being': {
    cornish_garden_path: "/images/covers/moments-of-being.jpg",
    gordon_square_bloomsbury: "/images/covers/moments-of-being.jpg",
    hyde_park_gate_drawing_room: "/images/covers/moments-of-being.jpg",
    monks_house_writing_lodge: "/images/covers/moments-of-being.jpg",
    talland_house_nursery: "/images/covers/moments-of-being.jpg",
    default: "/images/covers/moments-of-being.jpg"
  },
  'white-nights': {
    dreamer_attic_room: "/images/covers/white-nights.jpg",
    grandmother_wooden_house: "/images/covers/white-nights.jpg",
    petersburg_canal_embankment: "/images/covers/white-nights.jpg",
    rainy_petersburg_morning: "/images/covers/white-nights.jpg",
    summer_gardens_twilight: "/images/covers/white-nights.jpg",
    default: "/images/covers/white-nights.jpg"
  },
  'humiliated-and-insulted': {
    aristocratic_restaurant_salon: "/images/covers/humiliated-and-insulted.jpg",
    ichmenyev_family_parlor: "/images/covers/humiliated-and-insulted.jpg",
    natasha_fontanka_room: "/images/covers/humiliated-and-insulted.jpg",
    petersburg_rainy_street: "/images/covers/humiliated-and-insulted.jpg",
    vanya_garret_lodging: "/images/covers/humiliated-and-insulted.jpg",
    default: "/images/covers/humiliated-and-insulted.jpg"
  },
  'the-eternal-husband': {
    petersburg_cemetery_station: "/images/covers/the-eternal-husband.jpg",
    pogoryeltsev_summer_dacha: "/images/covers/the-eternal-husband.jpg",
    shabby_lodging_quarters: "/images/covers/the-eternal-husband.jpg",
    velchaninov_petersburg_parlor: "/images/covers/the-eternal-husband.jpg",
    zahlebinin_country_estate: "/images/covers/the-eternal-husband.jpg",
    default: "/images/covers/the-eternal-husband.jpg"
  },
  'the-adolescent': {
    gambling_saloon_night: "/images/covers/the-adolescent.jpg",
    lambert_shadowed_parlor: "/images/covers/the-adolescent.jpg",
    petersburg_winter_embankment: "/images/covers/the-adolescent.jpg",
    sokolsky_aristocratic_mansion: "/images/covers/the-adolescent.jpg",
    versilov_family_lodging: "/images/covers/the-adolescent.jpg",
    default: "/images/covers/the-adolescent.jpg"
  },
  'a-gentle-creature': {
    aunts_cramped_parlor: "/images/covers/a-gentle-creature.jpg",
    candlelit_pawnshop_counter: "/images/covers/a-gentle-creature.jpg",
    frosted_window_winter_dusk: "/images/covers/a-gentle-creature.jpg",
    sickroom_pale_spring: "/images/covers/a-gentle-creature.jpg",
    silent_drawing_room: "/images/covers/a-gentle-creature.jpg",
    default: "/images/covers/a-gentle-creature.jpg"
  },
  'american-notes': {
    atlantic_steamship_deck: "/images/covers/american-notes.jpg",
    eastern_city_avenue: "/images/covers/american-notes.jpg",
    new_england_harbor_street: "/images/covers/american-notes.jpg",
    niagara_falls_overlook: "/images/covers/american-notes.jpg",
    western_river_steamboat: "/images/covers/american-notes.jpg",
    default: "/images/covers/american-notes.jpg"
  },
  'pictures-from-italy': {
    french_post_road: "/images/covers/pictures-from-italy.jpg",
    genoa_palazzo_terrace: "/images/covers/pictures-from-italy.jpg",
    naples_vesuvius_bay: "/images/covers/pictures-from-italy.jpg",
    roman_forum_ruins: "/images/covers/pictures-from-italy.jpg",
    venetian_lagoon_dream: "/images/covers/pictures-from-italy.jpg",
    default: "/images/covers/pictures-from-italy.jpg"
  },
  'mosquitoes': {
    french_quarter_studio: "/images/covers/mosquitoes.jpg",
    nausikaa_yacht_deck: "/images/covers/mosquitoes.jpg",
    new_orleans_night_wharf: "/images/covers/mosquitoes.jpg",
    pontchartrain_cypress_swamp: "/images/covers/mosquitoes.jpg",
    yacht_mahogany_saloon: "/images/covers/mosquitoes.jpg",
    default: "/images/covers/mosquitoes.jpg"
  },
  'contemplation': {
    gaslit_alley_dusk: "/images/covers/contemplation.jpg",
    old_town_window_pane: "/images/covers/contemplation.jpg",
    prague_country_lane: "/images/covers/contemplation.jpg",
    prague_evening_tram: "/images/covers/contemplation.jpg",
    winter_birch_walk: "/images/covers/contemplation.jpg",
    default: "/images/covers/contemplation.jpg"
  },
  'the-chimes': {
    alderman_cute_parlor: "/images/covers/the-chimes.jpg",
    belfry_spirit_tower: "/images/covers/the-chimes.jpg",
    bowley_hall_mansion: "/images/covers/the-chimes.jpg",
    church_doorway_wind: "/images/covers/the-chimes.jpg",
    veck_humble_lodging: "/images/covers/the-chimes.jpg",
    default: "/images/covers/the-chimes.jpg"
  },
  'the-cricket-on-the-hearth': {
    peerybingle_cottage_hearth: "/images/covers/the-cricket-on-the-hearth.jpg",
    plummer_toy_workshop: "/images/covers/the-cricket-on-the-hearth.jpg",
    tackleton_warehouse: "/images/covers/the-cricket-on-the-hearth.jpg",
    wedding_feast_parlor: "/images/covers/the-cricket-on-the-hearth.jpg",
    winter_carrier_lane: "/images/covers/the-cricket-on-the-hearth.jpg",
    default: "/images/covers/the-cricket-on-the-hearth.jpg"
  },
  'the-haunted-man-and-the-ghosts-bargain': {
    christmas_hall_banquet: "/images/covers/the-haunted-man-and-the-ghosts-bargain.jpg",
    college_cloister_courtyard: "/images/covers/the-haunted-man-and-the-ghosts-bargain.jpg",
    redlaw_college_study: "/images/covers/the-haunted-man-and-the-ghosts-bargain.jpg",
    swidger_lodge_hearth: "/images/covers/the-haunted-man-and-the-ghosts-bargain.jpg",
    tetterby_news_shop: "/images/covers/the-haunted-man-and-the-ghosts-bargain.jpg",
    default: "/images/covers/the-haunted-man-and-the-ghosts-bargain.jpg"
  },
  'the-battle-of-life': {
    jeddler_apple_orchard: "/images/covers/the-battle-of-life.jpg",
    jeddler_manor_study: "/images/covers/the-battle-of-life.jpg",
    nutmeg_grater_inn: "/images/covers/the-battle-of-life.jpg",
    snitchey_craggs_office: "/images/covers/the-battle-of-life.jpg",
    winter_village_hearth: "/images/covers/the-battle-of-life.jpg",
    default: "/images/covers/the-battle-of-life.jpg"
  },
  'a-childs-history-of-england': {
    ancient_britain_coast: "/images/covers/a-childs-history-of-england.jpg",
    canterbury_cathedral_nave: "/images/covers/a-childs-history-of-england.jpg",
    medieval_stone_castle: "/images/covers/a-childs-history-of-england.jpg",
    parliament_thames_vista: "/images/covers/a-childs-history-of-england.jpg",
    tudor_palace_court: "/images/covers/a-childs-history-of-england.jpg",
    default: "/images/covers/a-childs-history-of-england.jpg"
  },
  'netochka-nezvanova': {
    concert_hall_gallery: "/images/covers/netochka-nezvanova.jpg",
    evening_drawing_room: "/images/covers/netochka-nezvanova.jpg",
    mansion_library: "/images/covers/netochka-nezvanova.jpg",
    petersburg_garret: "/images/covers/netochka-nezvanova.jpg",
    princes_nursery: "/images/covers/netochka-nezvanova.jpg",
    default: "/images/covers/netochka-nezvanova.jpg"
  },
  'the-village-of-stepanchikovo': {
    country_post_road: "/images/covers/the-village-of-stepanchikovo.jpg",
    estate_study: "/images/covers/the-village-of-stepanchikovo.jpg",
    garden_pavilion: "/images/covers/the-village-of-stepanchikovo.jpg",
    grand_drawing_room: "/images/covers/the-village-of-stepanchikovo.jpg",
    manor_veranda: "/images/covers/the-village-of-stepanchikovo.jpg",
    default: "/images/covers/the-village-of-stepanchikovo.jpg"
  },
  'uncles-dream': {
    country_estate_retreat: "/images/covers/uncles-dream.jpg",
    mordasov_drawing_room: "/images/covers/uncles-dream.jpg",
    moskalyov_dining_parlor: "/images/covers/uncles-dream.jpg",
    princes_guest_chamber: "/images/covers/uncles-dream.jpg",
    provincial_town_square: "/images/covers/uncles-dream.jpg",
    default: "/images/covers/uncles-dream.jpg"
  },
  'the-stoker': {
    below_decks_corridor: "/images/covers/the-stoker.jpg",
    captains_stateroom: "/images/covers/the-stoker.jpg",
    harbor_launch_pier: "/images/covers/the-stoker.jpg",
    new_york_harbor_deck: "/images/covers/the-stoker.jpg",
    stokers_bunk_cabin: "/images/covers/the-stoker.jpg",
    default: "/images/covers/the-stoker.jpg"
  },
  'cosmos': {
    alexandria_great_library: "/images/covers/cosmos.jpg",
    pale_blue_earth_horizon: "/images/covers/cosmos.jpg",
    prague_astronomer_study: "/images/covers/cosmos.jpg",
    shores_of_cosmic_ocean: "/images/covers/cosmos.jpg",
    stellar_nursery_nebula: "/images/covers/cosmos.jpg",
    voyager_outer_planets_deck: "/images/covers/cosmos.jpg",
    default: "/images/covers/cosmos.jpg"
  },
  'the-art-of-loving': {
    bustling_city_promenade: "/images/covers/the-art-of-loving.jpg",
    conservatory_rehearsal_room: "/images/covers/the-art-of-loving.jpg",
    hearthlit_family_parlor: "/images/covers/the-art-of-loving.jpg",
    quiet_hillside_terrace: "/images/covers/the-art-of-loving.jpg",
    sunlit_courtyard_garden: "/images/covers/the-art-of-loving.jpg",
    wood_paneled_analyst_study: "/images/covers/the-art-of-loving.jpg",
    default: "/images/covers/the-art-of-loving.jpg"
  },
  'escape-from-freedom': {
    exile_seminar_library: "/images/covers/escape-from-freedom.jpg",
    harbor_dawn_promenade: "/images/covers/escape-from-freedom.jpg",
    medieval_guild_square: "/images/covers/escape-from-freedom.jpg",
    metropolitan_commuter_plaza: "/images/covers/escape-from-freedom.jpg",
    reformation_printing_house: "/images/covers/escape-from-freedom.jpg",
    weimar_twilight_street: "/images/covers/escape-from-freedom.jpg",
    default: "/images/covers/escape-from-freedom.jpg"
  },
  'the-denial-of-death': {
    candlelit_studio_atelier: "/images/covers/the-denial-of-death.jpg",
    cedar_view_study: "/images/covers/the-denial-of-death.jpg",
    civic_auditorium_balcony: "/images/covers/the-denial-of-death.jpg",
    classical_museum_gallery: "/images/covers/the-denial-of-death.jpg",
    psychiatric_seminar_room: "/images/covers/the-denial-of-death.jpg",
    twilight_hospital_window: "/images/covers/the-denial-of-death.jpg",
    default: "/images/covers/the-denial-of-death.jpg"
  },
  'zen-and-the-art-of-motorcycle-maintenance': {
    alpine_mountain_pass: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg",
    bozeman_porch_twilight: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg",
    garage_workbench: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg",
    pacific_coast_cliff: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg",
    prairie_highway_dawn: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg",
    roadside_camp_dusk: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg",
    default: "/images/covers/zen-and-the-art-of-motorcycle-maintenance.jpg"
  },
  'mere-christianity': {
    bbc_broadcast_studio: "/images/covers/mere-christianity.jpg",
    chapel_stained_glass: "/images/covers/mere-christianity.jpg",
    great_hall_doors: "/images/covers/mere-christianity.jpg",
    hearthside_common_room: "/images/covers/mere-christianity.jpg",
    oxford_cloister_dusk: "/images/covers/mere-christianity.jpg",
    wartime_tea_room: "/images/covers/mere-christianity.jpg",
    default: "/images/covers/mere-christianity.jpg"
  },
  'guns-germs-and-steel': {
    cajamarca_plaza: "/images/covers/guns-germs-and-steel.jpg",
    cartography_hall: "/images/covers/guns-germs-and-steel.jpg",
    fertile_crescent_terraces: "/images/covers/guns-germs-and-steel.jpg",
    new_guinea_coast: "/images/covers/guns-germs-and-steel.jpg",
    savanna_highlands: "/images/covers/guns-germs-and-steel.jpg",
    silk_road_foundry: "/images/covers/guns-germs-and-steel.jpg",
    default: "/images/covers/guns-germs-and-steel.jpg"
  },
  'sapiens-a-brief-history-of-humankind': {
    biotech_starlight_lab: "/images/covers/sapiens-a-brief-history-of-humankind.jpg",
    cartographers_observatory: "/images/covers/sapiens-a-brief-history-of-humankind.jpg",
    imperial_harbor_square: "/images/covers/sapiens-a-brief-history-of-humankind.jpg",
    industrial_clocktower: "/images/covers/sapiens-a-brief-history-of-humankind.jpg",
    mesopotamian_granary: "/images/covers/sapiens-a-brief-history-of-humankind.jpg",
    savanna_firelight_cave: "/images/covers/sapiens-a-brief-history-of-humankind.jpg",
    default: "/images/covers/sapiens-a-brief-history-of-humankind.jpg"
  },
  'the-war-of-the-worlds': {
    dead_london_primrose_hill: "/images/covers/the-war-of-the-worlds.jpg",
    horsell_common_crater: "/images/covers/the-war-of-the-worlds.jpg",
    london_exodus_road: "/images/covers/the-war-of-the-worlds.jpg",
    sheen_ruined_house: "/images/covers/the-war-of-the-worlds.jpg",
    thames_valley_ferry: "/images/covers/the-war-of-the-worlds.jpg",
    woking_cottage_lane: "/images/covers/the-war-of-the-worlds.jpg",
    default: "/images/covers/the-war-of-the-worlds.jpg"
  },
  'twenty-thousand-leagues-under-the-sea': {
    abraham_lincoln_deck: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg",
    antarctic_ice_barrier: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg",
    maelstrom_storm_seas: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg",
    nautilus_grand_saloon: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg",
    submarine_coral_forest: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg",
    sunken_atlantis_ruins: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg",
    default: "/images/covers/twenty-thousand-leagues-under-the-sea.jpg"
  },
  'around-the-world-in-eighty-days': {
    american_prairie_railroad: "/images/covers/around-the-world-in-eighty-days.jpg",
    atlantic_steamer_deck: "/images/covers/around-the-world-in-eighty-days.jpg",
    hong_kong_harbor_sail: "/images/covers/around-the-world-in-eighty-days.jpg",
    indian_jungle_temple: "/images/covers/around-the-world-in-eighty-days.jpg",
    london_reform_club: "/images/covers/around-the-world-in-eighty-days.jpg",
    suez_oriental_harbor: "/images/covers/around-the-world-in-eighty-days.jpg",
    default: "/images/covers/around-the-world-in-eighty-days.jpg"
  },
  'a-dolls-house': {
    helmer_christmas_parlor: "/images/covers/a-dolls-house.jpg",
    helmer_study_threshold: "/images/covers/a-dolls-house.jpg",
    masquerade_candlelit_salon: "/images/covers/a-dolls-house.jpg",
    midnight_doorway_snow: "/images/covers/a-dolls-house.jpg",
    winter_parlor_dusk: "/images/covers/a-dolls-house.jpg",
    default: "/images/covers/a-dolls-house.jpg"
  },
  'cyrano-de-bergerac': {
    arras_siege_ramparts: "/images/covers/cyrano-de-bergerac.jpg",
    convent_autumn_garden: "/images/covers/cyrano-de-bergerac.jpg",
    hotel_de_bourgogne_hall: "/images/covers/cyrano-de-bergerac.jpg",
    ragueneau_pastry_shop: "/images/covers/cyrano-de-bergerac.jpg",
    roxane_moonlit_balcony: "/images/covers/cyrano-de-bergerac.jpg",
    default: "/images/covers/cyrano-de-bergerac.jpg"
  },
  'the-cherry-orchard': {
    candlelit_estate_ballroom: "/images/covers/the-cherry-orchard.jpg",
    nursery_blossoming_dawn: "/images/covers/the-cherry-orchard.jpg",
    open_meadow_shrine: "/images/covers/the-cherry-orchard.jpg",
    stripped_autumn_nursery: "/images/covers/the-cherry-orchard.jpg",
    default: "/images/covers/the-cherry-orchard.jpg"
  },
  'uncle-vanya': {
    manor_drawing_room: "/images/covers/uncle-vanya.jpg",
    manor_garden_samovar: "/images/covers/uncle-vanya.jpg",
    stormlit_dining_room: "/images/covers/uncle-vanya.jpg",
    voitski_study_autumn: "/images/covers/uncle-vanya.jpg",
    default: "/images/covers/uncle-vanya.jpg"
  },
  'the-seagull': {
    lakeside_park_stage: "/images/covers/the-seagull.jpg",
    manor_dining_room_departure: "/images/covers/the-seagull.jpg",
    sunlit_croquet_lawn: "/images/covers/the-seagull.jpg",
    treplieff_writing_room: "/images/covers/the-seagull.jpg",
    default: "/images/covers/the-seagull.jpg"
  },
  'the-importance-of-being-earnest': {
    half_moon_street_flat: "/images/covers/the-importance-of-being-earnest.jpg",
    woolton_manor_drawing_room: "/images/covers/the-importance-of-being-earnest.jpg",
    woolton_manor_rose_garden: "/images/covers/the-importance-of-being-earnest.jpg",
    default: "/images/covers/the-importance-of-being-earnest.jpg"
  },
  'the-education-of-henry-adams': {
    american_west: "/images/covers/the-education-of-henry-adams.jpg",
    chartres_cathedral: "/images/covers/the-education-of-henry-adams.jpg",
    european_study: "/images/covers/the-education-of-henry-adams.jpg",
    harvard_yard: "/images/covers/the-education-of-henry-adams.jpg",
    london_legation: "/images/covers/the-education-of-henry-adams.jpg",
    paris_dynamo_hall: "/images/covers/the-education-of-henry-adams.jpg",
    quincy_boston: "/images/covers/the-education-of-henry-adams.jpg",
    washington_capitol: "/images/covers/the-education-of-henry-adams.jpg",
    default: "/images/covers/the-education-of-henry-adams.jpg"
  },
  'creative-evolution': {
    botanical_conservatory: "/images/covers/creative-evolution.jpg",
    cinema_projection_room: "/images/covers/creative-evolution.jpg",
    classical_academy: "/images/covers/creative-evolution.jpg",
    geometrical_observatory: "/images/covers/creative-evolution.jpg",
    living_forest_canopy: "/images/covers/creative-evolution.jpg",
    microscope_laboratory: "/images/covers/creative-evolution.jpg",
    paris_lecture_hall: "/images/covers/creative-evolution.jpg",
    default: "/images/covers/creative-evolution.jpg"
  },
  'the-poisonwood-bible': {
    georgia_island_shore: "/images/covers/the-poisonwood-bible.jpg",
    independence_plaza: "/images/covers/the-poisonwood-bible.jpg",
    kilanga_red_clay_village: "/images/covers/the-poisonwood-bible.jpg",
    kwilu_riverbank: "/images/covers/the-poisonwood-bible.jpg",
    leopoldville_market: "/images/covers/the-poisonwood-bible.jpg",
    mission_house_porch: "/images/covers/the-poisonwood-bible.jpg",
    poisonwood_garden: "/images/covers/the-poisonwood-bible.jpg",
    rainforest_canopy: "/images/covers/the-poisonwood-bible.jpg",
    default: "/images/covers/the-poisonwood-bible.jpg"
  },
  'history-of-the-american-frontier': {
    appalachian_wilderness: "/images/covers/history-of-the-american-frontier.jpg",
    california_mining_camp: "/images/covers/history-of-the-american-frontier.jpg",
    erie_canal_waterway: "/images/covers/history-of-the-american-frontier.jpg",
    frontier_town_dusk: "/images/covers/history-of-the-american-frontier.jpg",
    great_plains_ranch: "/images/covers/history-of-the-american-frontier.jpg",
    louisiana_prairie: "/images/covers/history-of-the-american-frontier.jpg",
    ohio_river_valley: "/images/covers/history-of-the-american-frontier.jpg",
    oregon_trail_wagons: "/images/covers/history-of-the-american-frontier.jpg",
    transcontinental_railroad: "/images/covers/history-of-the-american-frontier.jpg",
    western_frontier_cabin: "/images/covers/history-of-the-american-frontier.jpg",
    default: "/images/covers/history-of-the-american-frontier.jpg"
  },
  'collected-poems-of-robert-frost': {
    apple_orchard_dusk: "/images/covers/collected-poems-of-robert-frost.jpg",
    autumn_birch_woods: "/images/covers/collected-poems-of-robert-frost.jpg",
    farmhouse_hearth: "/images/covers/collected-poems-of-robert-frost.jpg",
    mountain_brook: "/images/covers/collected-poems-of-robert-frost.jpg",
    new_england_pasture: "/images/covers/collected-poems-of-robert-frost.jpg",
    snowy_woods_evening: "/images/covers/collected-poems-of-robert-frost.jpg",
    stone_wall_meadow: "/images/covers/collected-poems-of-robert-frost.jpg",
    winter_night_lane: "/images/covers/collected-poems-of-robert-frost.jpg",
    default: "/images/covers/collected-poems-of-robert-frost.jpg"
  },
  'uncle-toms-cabin': {
    canadian_harbor: "/images/covers/uncle-toms-cabin.jpg",
    frozen_ohio_river: "/images/covers/uncle-toms-cabin.jpg",
    kentucky_cabin: "/images/covers/uncle-toms-cabin.jpg",
    legree_quarters: "/images/covers/uncle-toms-cabin.jpg",
    mississippi_steamboat: "/images/covers/uncle-toms-cabin.jpg",
    new_orleans_courtyard: "/images/covers/uncle-toms-cabin.jpg",
    quaker_settlement: "/images/covers/uncle-toms-cabin.jpg",
    red_river_plantation: "/images/covers/uncle-toms-cabin.jpg",
    shelby_parlor: "/images/covers/uncle-toms-cabin.jpg",
    st_clare_veranda: "/images/covers/uncle-toms-cabin.jpg",
    default: "/images/covers/uncle-toms-cabin.jpg"
  },
  'gone-with-the-wind': {
    atlanta_hospital: "/images/covers/gone-with-the-wind.jpg",
    atlanta_jail: "/images/covers/gone-with-the-wind.jpg",
    burning_atlanta: "/images/covers/gone-with-the-wind.jpg",
    misty_georgia_dawn: "/images/covers/gone-with-the-wind.jpg",
    peachtree_mansion: "/images/covers/gone-with-the-wind.jpg",
    ruined_tara: "/images/covers/gone-with-the-wind.jpg",
    tara_porch: "/images/covers/gone-with-the-wind.jpg",
    twelve_oaks_lawn: "/images/covers/gone-with-the-wind.jpg",
    default: "/images/covers/gone-with-the-wind.jpg"
  },
  'henderson-the-rain-king': {
    arctic_tarmac: "/images/covers/henderson-the-rain-king.jpg",
    arnewi_village: "/images/covers/henderson-the-rain-king.jpg",
    connecticut_farm: "/images/covers/henderson-the-rain-king.jpg",
    dry_cistern: "/images/covers/henderson-the-rain-king.jpg",
    lion_den: "/images/covers/henderson-the-rain-king.jpg",
    monsoon_storm: "/images/covers/henderson-the-rain-king.jpg",
    savanna_trail: "/images/covers/henderson-the-rain-king.jpg",
    wariri_arena: "/images/covers/henderson-the-rain-king.jpg",
    default: "/images/covers/henderson-the-rain-king.jpg"
  },
  'the-problems-of-philosophy': {
    cambridge_study: "/images/covers/the-problems-of-philosophy.jpg",
    cosmic_contemplation: "/images/covers/the-problems-of-philosophy.jpg",
    dining_table_light: "/images/covers/the-problems-of-philosophy.jpg",
    idealism_conservatory: "/images/covers/the-problems-of-philosophy.jpg",
    induction_countryside: "/images/covers/the-problems-of-philosophy.jpg",
    platonic_observatory: "/images/covers/the-problems-of-philosophy.jpg",
    sensory_laboratory: "/images/covers/the-problems-of-philosophy.jpg",
    truth_courtroom: "/images/covers/the-problems-of-philosophy.jpg",
    default: "/images/covers/the-problems-of-philosophy.jpg"
  },
  'the-world-crisis': {
    admiralty_war_room: "/images/covers/the-world-crisis.jpg",
    armistice_london: "/images/covers/the-world-crisis.jpg",
    dardanelles_strait: "/images/covers/the-world-crisis.jpg",
    flanders_trenches: "/images/covers/the-world-crisis.jpg",
    jutland_mist: "/images/covers/the-world-crisis.jpg",
    munitions_foundry: "/images/covers/the-world-crisis.jpg",
    north_sea_dreadnoughts: "/images/covers/the-world-crisis.jpg",
    whitehall_twilight: "/images/covers/the-world-crisis.jpg",
    default: "/images/covers/the-world-crisis.jpg"
  },
  'the-adventures-of-sherlock-holmes': {
    baker_street_study: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    boscombe_pool: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    briony_lodge: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    copper_beeches_estate: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    country_train_carriage: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    foggy_london_lane: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    opium_den_wharf: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    pawnshop_cellar: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    snowy_covent_garden: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    stoke_moran_manor: "/images/covers/the-adventures-of-sherlock-holmes.jpg",
    default: "/images/covers/the-adventures-of-sherlock-holmes.jpg"
  },
  'a-room-with-a-view': {
    fiesole_violets: "/images/covers/a-room-with-a-view.jpg",
    florentine_balcony: "/images/covers/a-room-with-a-view.jpg",
    london_flat: "/images/covers/a-room-with-a-view.jpg",
    pensione_bertolini: "/images/covers/a-room-with-a-view.jpg",
    piazza_signoria: "/images/covers/a-room-with-a-view.jpg",
    sacred_lake_woods: "/images/covers/a-room-with-a-view.jpg",
    santa_croce_nave: "/images/covers/a-room-with-a-view.jpg",
    surrey_drawing_room: "/images/covers/a-room-with-a-view.jpg",
    windy_corner_garden: "/images/covers/a-room-with-a-view.jpg",
    default: "/images/covers/a-room-with-a-view.jpg"
  },
  'the-yellow-wallpaper': {
    colonial_estate: "/images/covers/the-yellow-wallpaper.jpg",
    moonlit_bars: "/images/covers/the-yellow-wallpaper.jpg",
    peeling_walls: "/images/covers/the-yellow-wallpaper.jpg",
    shattered_nursery: "/images/covers/the-yellow-wallpaper.jpg",
    yellow_nursery: "/images/covers/the-yellow-wallpaper.jpg",
    default: "/images/covers/the-yellow-wallpaper.jpg"
  },
  'little-women': {
    attic_writing_desk: "/images/covers/little-women.jpg",
    european_promenade: "/images/covers/little-women.jpg",
    laurence_mansion: "/images/covers/little-women.jpg",
    march_parlor: "/images/covers/little-women.jpg",
    new_england_meadow: "/images/covers/little-women.jpg",
    new_york_boardinghouse: "/images/covers/little-women.jpg",
    plumfield_orchard: "/images/covers/little-women.jpg",
    quiet_sickroom: "/images/covers/little-women.jpg",
    rainy_umbrella_lane: "/images/covers/little-women.jpg",
    default: "/images/covers/little-women.jpg"
  },
  'the-legend-of-sleepy-hollow': {
    autumn_frolic_hall: "/images/covers/the-legend-of-sleepy-hollow.jpg",
    dutch_tavern_hearth: "/images/covers/the-legend-of-sleepy-hollow.jpg",
    haunted_hollow_bridge: "/images/covers/the-legend-of-sleepy-hollow.jpg",
    schoolhouse_brook: "/images/covers/the-legend-of-sleepy-hollow.jpg",
    tarrytown_valley: "/images/covers/the-legend-of-sleepy-hollow.jpg",
    van_tassel_farm: "/images/covers/the-legend-of-sleepy-hollow.jpg",
    default: "/images/covers/the-legend-of-sleepy-hollow.jpg"
  },
  'the-blue-castle': {
    autumn_lake_shore: "/images/covers/the-blue-castle.jpg",
    deerwood_parlor: "/images/covers/the-blue-castle.jpg",
    dr_trent_office: "/images/covers/the-blue-castle.jpg",
    muskoka_blue_castle: "/images/covers/the-blue-castle.jpg",
    roaring_abel_cabin: "/images/covers/the-blue-castle.jpg",
    stirling_dining_room: "/images/covers/the-blue-castle.jpg",
    winter_railway_trestle: "/images/covers/the-blue-castle.jpg",
    default: "/images/covers/the-blue-castle.jpg"
  },
  'a-modest-proposal': {
    candlelit_pamphlet_desk: "/images/covers/a-modest-proposal.jpg",
    dublin_fog_streets: "/images/covers/a-modest-proposal.jpg",
    georgian_counting_house: "/images/covers/a-modest-proposal.jpg",
    parliament_chambers: "/images/covers/a-modest-proposal.jpg",
    default: "/images/covers/a-modest-proposal.jpg"
  },
  'the-enchiridion': {
    aegean_harbor_pier: "/images/covers/the-enchiridion.jpg",
    classical_amphitheater: "/images/covers/the-enchiridion.jpg",
    lamp_lit_study: "/images/covers/the-enchiridion.jpg",
    marble_agora_steps: "/images/covers/the-enchiridion.jpg",
    nicopolis_stoa: "/images/covers/the-enchiridion.jpg",
    olive_grove_courtyard: "/images/covers/the-enchiridion.jpg",
    starlit_terrace: "/images/covers/the-enchiridion.jpg",
    twilight_colonnade: "/images/covers/the-enchiridion.jpg",
    default: "/images/covers/the-enchiridion.jpg"
  },
  'lysistrata': {
    acropolis_banquet_terrace: "/images/covers/lysistrata.jpg",
    acropolis_gates_siege: "/images/covers/lysistrata.jpg",
    acropolis_steps_dawn: "/images/covers/lysistrata.jpg",
    athenian_agora: "/images/covers/lysistrata.jpg",
    citadel_courtyard: "/images/covers/lysistrata.jpg",
    sanctuary_slope: "/images/covers/lysistrata.jpg",
    default: "/images/covers/lysistrata.jpg"
  },
  'the-everlasting': {
    ancient_keep_hall: "/images/covers/the-everlasting.jpg",
    ashen_moor_camp: "/images/covers/the-everlasting.jpg",
    candlelit_watchtower: "/images/covers/the-everlasting.jpg",
    dominion_archive: "/images/covers/the-everlasting.jpg",
    misty_chapel_yard: "/images/covers/the-everlasting.jpg",
    shattered_ridge_storm: "/images/covers/the-everlasting.jpg",
    sunlit_meadow_road: "/images/covers/the-everlasting.jpg",
    default: "/images/covers/the-everlasting.jpg"
  },
  'the-tainted-cup': {
    ana_shuttered_study: "/images/covers/the-tainted-cup.jpg",
    bastion_council_hall: "/images/covers/the-tainted-cup.jpg",
    daretana_manor_chamber: "/images/covers/the-tainted-cup.jpg",
    dawn_bastion_rampart: "/images/covers/the-tainted-cup.jpg",
    rainy_canton_bridge: "/images/covers/the-tainted-cup.jpg",
    talagray_sea_wall: "/images/covers/the-tainted-cup.jpg",
    default: "/images/covers/the-tainted-cup.jpg"
  },
  'someone-you-can-build-a-nest-in': {
    autumn_woodland_lane: "/images/covers/someone-you-can-build-a-nest-in.jpg",
    moonlit_estate_courtyard: "/images/covers/someone-you-can-build-a-nest-in.jpg",
    quiet_birch_clearing: "/images/covers/someone-you-can-build-a-nest-in.jpg",
    ruined_manor_cellar: "/images/covers/someone-you-can-build-a-nest-in.jpg",
    underlook_cottage_hearth: "/images/covers/someone-you-can-build-a-nest-in.jpg",
    wulfyre_dining_hall: "/images/covers/someone-you-can-build-a-nest-in.jpg",
    default: "/images/covers/someone-you-can-build-a-nest-in.jpg"
  },
  'a-desolation-called-peace': {
    first_contact_airlock: "/images/covers/a-desolation-called-peace.jpg",
    flagship_command_bridge: "/images/covers/a-desolation-called-peace.jpg",
    flagship_linguistics_lab: "/images/covers/a-desolation-called-peace.jpg",
    imperial_palace_garden: "/images/covers/a-desolation-called-peace.jpg",
    lsel_station_dock: "/images/covers/a-desolation-called-peace.jpg",
    orbital_star_balcony: "/images/covers/a-desolation-called-peace.jpg",
    default: "/images/covers/a-desolation-called-peace.jpg"
  },
  'network-effect': {
    alien_remnant_colony: "/images/covers/network-effect.jpg",
    art_dark_corridor: "/images/covers/network-effect.jpg",
    colony_reactor_vault: "/images/covers/network-effect.jpg",
    perihelion_bridge_view: "/images/covers/network-effect.jpg",
    survey_shuttle_deck: "/images/covers/network-effect.jpg",
    default: "/images/covers/network-effect.jpg"
  },
  'foundation-and-empire': {
    imperial_flagship_bridge: "/images/covers/foundation-and-empire.jpg",
    kalgan_pleasure_promenade: "/images/covers/foundation-and-empire.jpg",
    siwenna_patrician_villa: "/images/covers/foundation-and-empire.jpg",
    terminus_time_vault: "/images/covers/foundation-and-empire.jpg",
    trantor_great_library: "/images/covers/foundation-and-empire.jpg",
    trantor_twilight_terrace: "/images/covers/foundation-and-empire.jpg",
    default: "/images/covers/foundation-and-empire.jpg"
  },
  'second-foundation': {
    darell_study_terminus: "/images/covers/second-foundation.jpg",
    kalgan_spaceport_bay: "/images/covers/second-foundation.jpg",
    rossem_frozen_outpost: "/images/covers/second-foundation.jpg",
    terminus_council_hall: "/images/covers/second-foundation.jpg",
    trantor_farm_terrace: "/images/covers/second-foundation.jpg",
    trantor_speakers_sanctum: "/images/covers/second-foundation.jpg",
    default: "/images/covers/second-foundation.jpg"
  },
  'foundations-edge': {
    far_star_cockpit: "/images/covers/foundations-edge.jpg",
    far_star_twilight_deck: "/images/covers/foundations-edge.jpg",
    gaia_emerald_meadow: "/images/covers/foundations-edge.jpg",
    gaia_orbital_standoff: "/images/covers/foundations-edge.jpg",
    terminus_mayor_tower: "/images/covers/foundations-edge.jpg",
    trantor_radiant_chamber: "/images/covers/foundations-edge.jpg",
    default: "/images/covers/foundations-edge.jpg"
  },
  'foundation-and-earth': {
    aurora_overgrown_ruins: "/images/covers/foundation-and-earth.jpg",
    comporellon_winter_port: "/images/covers/foundation-and-earth.jpg",
    daneel_lunar_sanctum: "/images/covers/foundation-and-earth.jpg",
    earth_lunar_crater_vault: "/images/covers/foundation-and-earth.jpg",
    melpomenia_marble_hall: "/images/covers/foundation-and-earth.jpg",
    solaria_estate_garden: "/images/covers/foundation-and-earth.jpg",
    default: "/images/covers/foundation-and-earth.jpg"
  },
  'prelude-to-foundation': {
    dahl_heatsink_sector: "/images/covers/prelude-to-foundation.jpg",
    imperial_palace_gardens: "/images/covers/prelude-to-foundation.jpg",
    mycogen_microfood_domes: "/images/covers/prelude-to-foundation.jpg",
    streeling_university_dome: "/images/covers/prelude-to-foundation.jpg",
    trantor_twilight_promenade: "/images/covers/prelude-to-foundation.jpg",
    wye_grand_hall: "/images/covers/prelude-to-foundation.jpg",
    default: "/images/covers/prelude-to-foundation.jpg"
  },
  'forward-the-foundation': {
    amaryl_radiant_lab: "/images/covers/forward-the-foundation.jpg",
    imperial_ministry_balcony: "/images/covers/forward-the-foundation.jpg",
    seldon_vault_studio: "/images/covers/forward-the-foundation.jpg",
    streeling_library_balcony: "/images/covers/forward-the-foundation.jpg",
    streeling_observatory_dusk: "/images/covers/forward-the-foundation.jpg",
    trantor_observatory_twilight: "/images/covers/forward-the-foundation.jpg",
    default: "/images/covers/forward-the-foundation.jpg"
  },
  'the-conquest-of-happiness': {
    byronic_cliff: "/images/covers/the-conquest-of-happiness.jpg",
    craftsman_study: "/images/covers/the-conquest-of-happiness.jpg",
    gothic_cloister: "/images/covers/the-conquest-of-happiness.jpg",
    hearthside_home: "/images/covers/the-conquest-of-happiness.jpg",
    hilltop_meadow: "/images/covers/the-conquest-of-happiness.jpg",
    london_street: "/images/covers/the-conquest-of-happiness.jpg",
    public_square: "/images/covers/the-conquest-of-happiness.jpg",
    salon_parlor: "/images/covers/the-conquest-of-happiness.jpg",
    starry_observatory: "/images/covers/the-conquest-of-happiness.jpg",
    sunlit_garden: "/images/covers/the-conquest-of-happiness.jpg",
    default: "/images/covers/the-conquest-of-happiness.jpg"
  },
  'exhalation': {
    arecibo_canopy: "/images/covers/exhalation.jpg",
    argon_observatory: "/images/covers/exhalation.jpg",
    baghdad_bazaar: "/images/covers/exhalation.jpg",
    creation_museum: "/images/covers/exhalation.jpg",
    data_earth_studio: "/images/covers/exhalation.jpg",
    predictor_lab: "/images/covers/exhalation.jpg",
    prism_salon: "/images/covers/exhalation.jpg",
    tiv_archive_split: "/images/covers/exhalation.jpg",
    victorian_parlor: "/images/covers/exhalation.jpg",
    default: "/images/covers/exhalation.jpg"
  },
  'three-moments-of-an-explosion': {
    floating_iceberg_sky: "/images/covers/three-moments-of-an-explosion.jpg",
    midnight_cinema_booth: "/images/covers/three-moments-of-an-explosion.jpg",
    misty_forest_lake: "/images/covers/three-moments-of-an-explosion.jpg",
    quiet_mortuary_hall: "/images/covers/three-moments-of-an-explosion.jpg",
    suffolk_shingle_coast: "/images/covers/three-moments-of-an-explosion.jpg",
    thames_detonation: "/images/covers/three-moments-of-an-explosion.jpg",
    twilight_council_estate: "/images/covers/three-moments-of-an-explosion.jpg",
    velvet_card_room: "/images/covers/three-moments-of-an-explosion.jpg",
    victorian_anatomy_theatre: "/images/covers/three-moments-of-an-explosion.jpg",
    volcanic_dig: "/images/covers/three-moments-of-an-explosion.jpg",
    default: "/images/covers/three-moments-of-an-explosion.jpg"
  },
  'hugo-and-nebula-masters': {
    ancient_abbey: "/images/covers/hugo-and-nebula-masters.jpg",
    crystal_observatory: "/images/covers/hugo-and-nebula-masters.jpg",
    cybernetic_metropolis: "/images/covers/hugo-and-nebula-masters.jpg",
    desert_citadel: "/images/covers/hugo-and-nebula-masters.jpg",
    galactic_court: "/images/covers/hugo-and-nebula-masters.jpg",
    living_forest: "/images/covers/hugo-and-nebula-masters.jpg",
    quantum_nexus: "/images/covers/hugo-and-nebula-masters.jpg",
    starship_bridge: "/images/covers/hugo-and-nebula-masters.jpg",
    default: "/images/covers/hugo-and-nebula-masters.jpg"
  },
  'generic': {
    default: ""
  }
};
