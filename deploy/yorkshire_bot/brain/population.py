"""Procedural population for the Moors 1900 world - deterministic from a seed. Fills the
towns with period North-York-Moors folk who fit the place. Scripted itineraries only (no
LLM yet). The curated deep cast lives in roster_sim.build_cast alongside this crowd."""
import random

try:
    from . import world
except ImportError:
    import world

MALE_FIRST = ["Amos","Tom","Jonty","Silas","Walter","Ezra","Joss","Wilf","Reuben","Clem","Abe",
              "Ned","Gideon","Enoch","Caleb","Isaac","Jabez","Zeb","Eli","Wilfrid","Hesketh"]
FEMALE_FIRST = ["Mary","Bess","Edith","Mag","Ada","Martha","Hannah","Nan","Dora","Esther","Lottie",
                "Florrie","Sal","Polly","Effie","Maud","Nelly","Patience","Ruth","Grace","Lettie","Dinah","Liza"]
SURNAME = ["Burnett","Agar","Featherstone","Raw","Pennock","Harland","Wetherill","Braithwaite",
           "Peirson","Dinsdale","Garbutt","Harker","Medd","Sleightholm","Hugill","Readman","Boyes",
           "Stonehouse","Verrill","Atkinson","Strickland","Thornton","Coverdale","Mortimer","Storm",
           "Welford","Pybus","Hodgson","Calvert","Frankland","Trattles","Theaker","Cockerill","Weatherill"]

COAST  = ["fisherman","fishwife","coble-man","cooper","net-mender","sailmaker","harbour-hand"]
WHITBY = ["jet-cutter","jet-carver","cooper","fishwife","sailmaker","ship's chandler","alum-worker"] + COAST
RAILW  = ["platelayer","porter","signalman","station-master","engine-driver","fireman","ganger"]
MARKET = ["market trader","butcher","baker","draper","innkeeper","blacksmith","carter","grocer","saddler"]
DALE   = ["shepherd","drover","farmer","herbwife","peat-cutter","gamekeeper","wheelwright","blacksmith",
          "parson","schoolmistress","alewife","cobbler","tailor","carter","midwife","ostler"]

# roles that read as women's in 1900; everything else goes to the men. Where a place's pool
# has no women's role (e.g. the ironstone village), women take a sensible village default.
FEMALE_ROLES = {"fishwife","herbwife","alewife","midwife","schoolmistress","washerwoman"}
FEMALE_DEFAULTS = ["schoolmistress","alewife","midwife","washerwoman","seamstress"]

def _roles_for(name):
    n = name.lower()
    if n == "whitby": return WHITBY
    if n in ("staithes","sandsend","robin hood's bay","ravenscar"): return COAST
    if n == "rosedale abbey": return ["ironstone miner","collier","kiln-man","calciner","quarryman"]
    if n == "pickering": return MARKET + DALE
    if n in ("grosmont","goathland","levisham","glaisdale","danby","egton","lealholm","castleton","sleights"):
        return RAILW + DALE
    return DALE

def _town_meta():
    return {t["name"]: t for t in world._DATA["towns"]}

def _nearest(name, meta):
    a = meta[name]; best, bd = None, 1e18
    for other, b in meta.items():
        if other == name: continue
        d = (a["x"]-b["x"])**2 + (a["z"]-b["z"])**2
        if d < bd: bd, best = d, other
    return best

def _line_and_adjacent(name):
    """If `name` is a station on some line, return (line, an adjacent station), else (None, None)."""
    for line, stops in world.LINES.items():
        if name in stops:
            i = stops.index(name)
            for j in (i+1, i-1):
                if 0 <= j < len(stops):
                    return line, stops[j]
    return None, None

def _itinerary(rng, home, nbr, line, adj):
    r = rng.random()
    if r < 0.48:
        return []                                  # home-body: stands/works in their town
    if nbr and r < 0.82:
        return [("walk", nbr), ("walk", home)]     # travels parish lanes (afoot or on pony)
    if line and adj:
        return [("rail", line, adj), ("rail", line, home)]   # occasional rail trip
    if nbr:
        return [("walk", nbr), ("walk", home)]
    return []

def generate_population(seed="moors-1900"):
    rng = random.Random(seed)
    meta = _town_meta()
    used, out = set(), []
    def mkname(pool):
        for _ in range(80):
            nm = f"{rng.choice(pool)} {rng.choice(SURNAME)}"
            if nm not in used:
                used.add(nm); return nm
        return f"{rng.choice(pool)} {rng.choice(SURNAME)} {len(used)}"
    for town in sorted(meta):                        # sorted -> deterministic order
        t = meta[town]
        count = 8 if t.get("tier") == 1 else 4
        roles = _roles_for(town)
        nbr = _nearest(town, meta)
        line, adj = _line_and_adjacent(town)
        slug = town.lower().replace(" ", "-").replace("'", "")
        for i in range(count):
            female = rng.random() < 0.5
            name = mkname(FEMALE_FIRST if female else MALE_FIRST)
            if female:
                cands = [r for r in roles if r in FEMALE_ROLES] or FEMALE_DEFAULTS
            else:
                cands = [r for r in roles if r not in FEMALE_ROLES] or roles
            out.append(dict(
                id=f"pop-{slug}-{i}",
                name=name,
                role=rng.choice(cands),
                place=town,
                itinerary=_itinerary(rng, town, nbr, line, adj),
            ))
    return out
