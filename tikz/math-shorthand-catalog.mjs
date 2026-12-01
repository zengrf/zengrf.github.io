// The catalogue maps input spellings to portable TeX. Package requirements
// belong to the emitted control sequences, so aliases share the same result.
import { maskTex } from './plot-tex.mjs';

export const shorthandEntries = [];
const entries = new Map();
const bareFonts = new Set();
const dependencies = new Map();
const words = (s) => s.split(/\s+/).filter(Boolean);

function add(name, tex, category, description, extra = {}) {
  if (entries.has(name)) throw new Error('Duplicate math shorthand: ' + name);
  const entry = { name, tex, category, description, ...extra };
  entries.set(name, entry);
  shorthandEntries.push(entry);
}

function alphabet(prefixes, command, family, letters) {
  for (const prefix of words(prefixes)) {
    add(prefix, '\\' + command, 'Alphabets', family + ' alphabet', { family, args: 1 });
    for (const letter of letters) {
      const name = prefix + letter;
      add(name, '\\' + command + '{' + letter + '}', 'Alphabets', family + ' ' + letter, { family });
      if (capitals.includes(letter)) bareFonts.add(name);
    }
  }
}

const capitals = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const alphanumeric = capitals + capitals.toLowerCase() + '0123456789';
// The standard AMS blackboard font, CM calligraphic and Euler Script alphabets
// contain capitals. Lowercase input for those families would print the wrong glyph.
alphabet('b bb', 'mathbb', 'Blackboard bold', capitals);
alphabet('c cal', 'mathcal', 'Calligraphic', capitals);
alphabet('s scr', 'mathscr', 'Script', capitals);
alphabet('sf', 'mathsf', 'Sans serif', alphanumeric);
alphabet('fr frak', 'mathfrak', 'Fraktur', alphanumeric);
alphabet('bf bold', 'mathbf', 'Bold', alphanumeric);
alphabet('rm', 'mathrm', 'Upright roman', alphanumeric);
alphabet('it', 'mathit', 'Italic', alphanumeric);
alphabet('tt', 'mathtt', 'Typewriter', alphanumeric);

// One line per spelling (or group of synonyms), with its searchable meaning.
function named(category, rows) {
  for (const row of rows.trim().split('\n')) {
    const [names, description, typeset] = row.trim().split('|');
    const [first, ...aliases] = words(names);
    for (const name of [first, ...aliases]) {
      add(name, '\\operatorname{' + (typeset || first) + '}', category, description);
    }
  }
}
function native(category, names, pkg, desc) {
  for (const name of words(names)) {
    add(name, '\\' + name, category, desc || name);
    if (pkg) dependencies.set(name, pkg);
  }
}
function literal(category, rows) {
  for (const [names, tex, description] of rows) {
    for (const name of words(names)) add(name, tex, category, description);
  }
}

literal('Number systems', [
  ['NN', '\\mathbb{N}', 'Natural numbers'],
  ['ZZ', '\\mathbb{Z}', 'Integers'],
  ['QQ', '\\mathbb{Q}', 'Rational numbers'],
  ['RR', '\\mathbb{R}', 'Real numbers'],
  ['CC', '\\mathbb{C}', 'Complex numbers'],
  ['HH', '\\mathbb{H}', 'Quaternions or the hyperbolic plane'],
  ['FF', '\\mathbb{F}', 'Finite field'],
  ['KK', '\\mathbb{K}', 'Scalar field'],
  ['AA', '\\mathbb{A}', 'Affine space or adèles'],
  ['PP', '\\mathbb{P}', 'Projective space or probability'],
  ['TT', '\\mathbb{T}', 'Torus'],
  ['Zp', '\\mathbb{Z}_{p}', 'p-adic integers'],
  ['Qp', '\\mathbb{Q}_{p}', 'p-adic numbers'],
  ['Fp', '\\mathbb{F}_{p}', 'Finite field with p elements'],
  ['QQbar', '\\overline{\\mathbb{Q}}', 'Algebraic numbers'],
  ['ZZmod', '\\mathbb{Z}/n\\mathbb{Z}', 'Integers modulo n'],
  ['Fq', '\\mathbb{F}_{q}', 'Finite field with q elements'],
  ['CP', '\\mathbb{C}\\mathrm{P}', 'Complex projective space'],
  ['RP', '\\mathbb{R}\\mathrm{P}', 'Real projective space'],
]);

named(
  'Categories & homology',
  `
Hom|Homomorphisms or morphisms
Mor|Morphisms
End|Endomorphisms
Aut|Automorphism group
Iso|Isomorphisms
Ob|Objects
Fun|Functor category
Nat|Natural transformations
Map|Mapping space
Lan|Left Kan extension
Ran|Right Kan extension
id|Identity morphism
ev|Evaluation map
coev|Coevaluation map
dom|Domain
cod|Codomain
im image|Image
coim|Coimage
coker|Cokernel
Cone|Mapping cone
Cyl|Mapping cylinder
fib|Homotopy fiber
cofib|Homotopy cofiber
Ext|Derived Hom
Tor|Derived tensor product
RHom|Derived Hom complex
RMap|Derived mapping space
Tot|Total complex or totalization
Ho|Homotopy category
Ind|Ind-completion or induced representation
Coind|Coinduction
Kar|Karoubi envelope
sk|Skeleton
cosk|Coskeleton
`,
);
literal('Categories & homology', [
  ['colim', '\\operatorname*{colim}', 'Colimit'],
  ['hocolim', '\\operatorname*{hocolim}', 'Homotopy colimit'],
  ['holim', '\\operatorname*{holim}', 'Homotopy limit'],
]);
for (const [name, description] of [
  ['Set', 'Sets'],
  ['Grp', 'Groups'],
  ['Ab', 'Abelian groups'],
  ['Ring', 'Rings'],
  ['CRing', 'Commutative rings'],
  ['Mod', 'Modules'],
  ['Vect', 'Vector spaces'],
  ['Top', 'Topological spaces'],
  ['Cat', 'Categories'],
  ['sSet', 'Simplicial sets'],
  ['Man', 'Manifolds'],
  ['Sch', 'Schemes'],
  ['Sh', 'Sheaves'],
  ['PSh', 'Presheaves'],
  ['Coh', 'Coherent sheaves'],
  ['QCoh', 'Quasi-coherent sheaves'],
  ['Perf', 'Perfect complexes'],
])
  add(name, '\\mathsf{' + name + '}', 'Categories & homology', 'Category of ' + description.toLowerCase());
literal('Categories & homology', [
  ['op', '\\mathrm{op}', 'Opposite category superscript'],
  ['Ltensor', '\\mathbin{\\otimes^{\\mathbf{L}}}', 'Derived tensor product'],
  ['Rlim', '\\mathbf{R}\\!\\varprojlim', 'Right derived inverse limit'],
]);

named(
  'Algebra',
  `
Ann ann|Annihilator
rad|Radical
Jac|Jacobson radical
Nil|Nilradical or nilpotents
Frac|Fraction field
Quot|Quotients or Quot scheme
Supp|Support
Ass|Associated primes
Min|Minimal primes
ht|Height of a prime ideal
depth|Depth of a module
length|Length of a module
grade|Grade of an ideal
pd|Projective dimension
gldim|Global dimension
lcm|Least common multiple
ord|Order or valuation
Syl|Sylow subgroups
Stab|Stabilizer
Orb|Orbit
Cent|Centralizer
Norm|Normalizer or norm
Inn|Inner automorphisms
Out|Outer automorphisms
Irr|Irreducible representations
Rep|Representations
ch|Chern character or character
Sym|Symmetric algebra or power
Alt|Alternating power
Cl|Class group or Clifford algebra
gr|Associated graded
Der|Derivations
Lie|Lie algebra of a group
ad|Adjoint action of a Lie algebra
Ad|Adjoint action of a Lie group
`,
);
native('Algebra', 'ker gcd deg hom');

named(
  'Geometry & number theory',
  `
Spec|Prime spectrum
Spf|Formal spectrum
Spm|Maximal spectrum in analytic geometry
MaxSpec|Maximal spectrum
Proj|Projective spectrum
Pic|Picard group
Div|Divisors
divisor|Divisor of a rational function|div
CaDiv|Cartier divisors
Weil|Weil group
CH|Chow groups
Hilb|Hilbert scheme
Bl|Blow-up
Grassmannian Gr|Grassmannian|Gr
Fl|Flag variety
PGL|Projective general linear group
PSL|Projective special linear group
Gal|Galois group
Frob|Frobenius
Art|Artin map
Br|Brauer group
disc Disc|Discriminant
cond|Conductor
Nm|Field norm
Res|Restriction of scalars or resultant
Cor|Corestriction
res|Restriction or residue
cor|Corestriction
ind|Index or induction
charact|Characteristic|char
Sing|Singular locus
reg|Regular locus
red|Reduced structure
codim|Codimension
mult|Multiplicity
Jacobian|Jacobian variety|Jac
Alb|Albanese variety
NS|Néron–Severi group
Prym|Prym variety
WeilDiv|Weil divisors|WDiv
Sel|Selmer group
Kod|Kodaira dimension
Cliff|Clifford index
Prin|Principal divisors
`,
);

named(
  'Linear algebra',
  `
rank rk|Rank
nullity|Nullity
tr trace|Trace
Tr|Trace map
span|Linear span
diag|Diagonal matrix
adj|Adjugate
codiag|Codiagonal
sgn|Sign
pf|Pfaffian
Pf|Pfaffian
vecop|Vectorization|vec
colspace|Column space|Col
rowspace|Row space|Row
GL|General linear group
SL|Special linear group
SO|Special orthogonal group
SU|Special unitary group
Sp|Symplectic group
Spin|Spin group
Pin|Pin group
Ugroup|Unitary group|U
Ogroup|Orthogonal group|O
`,
);
native('Linear algebra', 'det dim');
literal('Linear algebra', [
  ['transpose', '\\mathsf{T}', 'Transpose superscript'],
  ['lgl', '\\mathfrak{gl}', 'General linear Lie algebra'],
  ['lsl', '\\mathfrak{sl}', 'Special linear Lie algebra'],
  ['lso', '\\mathfrak{so}', 'Orthogonal Lie algebra'],
  ['lsu', '\\mathfrak{su}', 'Special unitary Lie algebra'],
  ['lsp', '\\mathfrak{sp}', 'Symplectic Lie algebra'],
]);

native(
  'Analysis & calculus',
  'sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp arg lim limsup liminf max min sup inf',
);
native('Analysis & calculus', 'varlimsup varliminf varprojlim varinjlim injlim projlim', 'amsmath');
named(
  'Analysis & calculus',
  `
arsinh asinh|Inverse hyperbolic sine|arsinh
arcosh acosh|Inverse hyperbolic cosine|arcosh
artanh atanh|Inverse hyperbolic tangent|artanh
sinc|Unnormalized sinc function
erf|Error function
erfc|Complementary error function
diam|Diameter
dist|Distance
ess|Essential
Lip|Lipschitz seminorm
supp|Support of a function or distribution
osc|Oscillation
BMO|Bounded mean oscillation
VMO|Vanishing mean oscillation
essran|Essential range
PVint|Cauchy principal value|p.v.
WF|Wavefront set
Op|Pseudodifferential quantization
singSupp|Singular support|sing\\,supp
vol|Volume
meas|Measure
PV|Cauchy principal value
Resi|Complex residue|Res
conv|Convex hull
cone|Conic hull
cl|Closure
intop|Interior|int
graph|Graph of a function
sign|Sign function|sgn
Repart|Real part|Re
Impart|Imaginary part|Im
sech|Hyperbolic secant
csch|Hyperbolic cosecant
`,
);
literal('Analysis & calculus', [
  ['dd diff', '\\,\\mathrm{d}', 'Upright differential'],
  ['ii', '\\mathrm{i}', 'Imaginary unit'],
  ['ee', '\\mathrm{e}', 'Euler’s number'],
  ['esssup', '\\operatorname*{ess\\,sup}', 'Essential supremum'],
  ['essinf', '\\operatorname*{ess\\,inf}', 'Essential infimum'],
  ['Fourier', '\\mathcal{F}', 'Fourier transform'],
  ['Laplace', '\\mathcal{L}', 'Laplace transform'],
  ['Schwartz', '\\mathcal{S}', 'Schwartz space'],
  ['bigO', '\\mathcal{O}', 'Big O notation'],
  ['littleo', 'o', 'Little o notation'],
  ['dbar', '\\bar{\\partial}', 'Dolbeault operator'],
]);

named(
  'Topology & differential geometry',
  `
grad|Gradient
divergence|Divergence|div
curl|Curl
Hess|Hessian
Ric|Ricci tensor
Scal|Scalar curvature
Riem|Riemann tensor
IIform|Second fundamental form|II
injrad|Injectivity radius|inj
systole|Systole|sys
Hol|Holonomy
Exp|Exponential map
Diff|Diffeomorphisms
Homeo|Homeomorphisms
Isom|Isometries
Emb|Embeddings
Imm|Immersions
Met|Riemannian metrics
dR|De Rham cohomology subscript
skel|Skeleton
lk|Link
st|Star
Sd|Barycentric subdivision
CW|CW complexes
Singular|Singular complex|Sing
`,
);
literal('Topology & differential geometry', [
  ['piOne', '\\pi_{1}', 'Fundamental group'],
  ['piZero', '\\pi_{0}', 'Path components'],
  ['piN', '\\pi_{n}', 'Higher homotopy group'],
  ['dRham', '\\mathrm{dR}', 'De Rham cohomology subscript'],
  ['LieD', '\\mathcal{L}', 'Lie derivative'],
  ['laplacian', '\\Delta', 'Laplacian'],
]);

named(
  'Probability & statistics',
  `
Var var|Variance
Cov cov|Covariance
Corr corr|Correlation
sd|Standard deviation
SE|Standard error
MLE|Maximum likelihood estimator
MSE|Mean squared error
RMSE|Root mean squared error
Bias|Estimator bias
Med|Median
MAD|Median absolute deviation
Law|Law of a random variable
Bern|Bernoulli distribution
Binom|Binomial distribution
Pois|Poisson distribution
Unif|Uniform distribution
Geom|Geometric distribution
Mult|Multinomial distribution
KL|Kullback–Leibler divergence
Ent|Entropy
TV|Total variation
cdf|Cumulative distribution function|CDF
pdf|Probability density function|PDF
iid|Independent and identically distributed|i.i.d.
`,
);
native('Probability & statistics', 'Pr');
literal('Probability & statistics', [
  ['EE expect', '\\mathbb{E}', 'Expectation'],
  ['Prob', '\\mathbb{P}', 'Probability measure'],
  ['Normal', '\\mathcal{N}', 'Gaussian distribution'],
  ['indicator', '\\mathbf{1}', 'Indicator function'],
  ['indep', '\\mathrel{\\perp\\!\\!\\!\\perp}', 'Statistical independence'],
  ['given', '\\mid', 'Conditional probability separator'],
]);

named(
  'Optimization',
  `
prox|Proximal operator
proj|Projection
epi|Epigraph
hypo|Hypograph
aff|Affine hull
relint|Relative interior
ri|Relative interior
lin|Linear hull
recc|Recession cone|rec
feas|Feasible set
saddle|Saddle points
`,
);
literal('Optimization', [
  ['argmin', '\\operatorname*{arg\\,min}', 'Minimizing arguments'],
  ['argmax', '\\operatorname*{arg\\,max}', 'Maximizing arguments'],
  ['minimize', '\\operatorname*{minimize}', 'Optimization objective'],
  ['maximize', '\\operatorname*{maximize}', 'Optimization objective'],
  ['subto', '\\text{subject to}', 'Optimization constraints'],
]);

named(
  'Logic & sets',
  `
card|Cardinality
cf|Cofinality
otp|Order type
Ord|Ordinals
On|Class of ordinals
TC|Transitive closure
Th|Theory
Sat|Satisfaction
Con|Consistency
Conseq|Logical consequence|Cn
Def|Definable subsets
acl|Algebraic closure
dcl|Definable closure
tp|Type
FV|Free variables
BV|Bound variables
ZF|Zermelo–Fraenkel set theory
ZFC|Zermelo–Fraenkel set theory with choice
`,
);
named(
  'Combinatorics & computing',
  `
ex|Extremal number
girth|Graph girth
tw|Treewidth
pw|Pathwidth
poly|Polynomial bound
polylog|Polylogarithmic bound
DTIME|Deterministic time class
NTIME|Nondeterministic time class
DSPACE|Deterministic space class
NSPACE|Nondeterministic space class
TIME|Time complexity class
SPACE|Space complexity class
Enc|Encryption
Dec|Decryption
negl|Negligible function
Hash|Hash function
`,
);
literal('Combinatorics & computing', [
  ['classP', '\\mathsf{P}', 'Deterministic polynomial time'],
  ['NP', '\\mathsf{NP}', 'Nondeterministic polynomial time'],
  ['coNP', '\\mathsf{coNP}', 'Complement of NP'],
  ['BPP', '\\mathsf{BPP}', 'Bounded-error probabilistic polynomial time'],
  ['BQP', '\\mathsf{BQP}', 'Bounded-error quantum polynomial time'],
  ['PSPACE', '\\mathsf{PSPACE}', 'Polynomial space'],
  ['EXPTIME', '\\mathsf{EXPTIME}', 'Exponential time'],
  ['bigOmega', '\\Omega', 'Asymptotic lower bound'],
  ['bigTheta', '\\Theta', 'Asymptotically tight bound'],
]);

native(
  'Greek',
  'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega',
);
native('Greek', 'varkappa digamma', 'amssymb');
native(
  'Relations',
  'le leq ge geq neq ne equiv sim simeq approx asymp cong propto ll gg prec preceq succ succeq parallel perp mid models vdash dashv in ni notin subset supset subseteq supseteq sqsubseteq sqsupseteq smile frown doteq bowtie',
);
native(
  'Relations',
  'nmid nparallel nleq ngeq nless ngtr lesssim gtrsim lessapprox gtrapprox leqslant geqslant leqq geqq lneq gneq lneqq gneqq subsetneq supsetneq nsubseteq nsupseteq subsetneqq supsetneqq lll ggg preccurlyeq succcurlyeq nvdash nvDash nVdash nVDash vDash Vdash Vvdash therefore because thickapprox Bumpeq bumpeq trianglelefteq trianglerighteq',
  'amssymb',
);
native(
  'Arrows',
  'to gets mapsto leftarrow rightarrow leftrightarrow Leftarrow Rightarrow Leftrightarrow longleftarrow longrightarrow longleftrightarrow Longleftarrow Longrightarrow Longleftrightarrow longmapsto hookrightarrow hookleftarrow leftharpoonup leftharpoondown rightharpoonup rightharpoondown rightleftharpoons uparrow downarrow updownarrow Uparrow Downarrow Updownarrow nearrow searrow swarrow nwarrow',
);
native('Arrows', 'implies impliedby iff', 'amsmath');
native(
  'Arrows',
  'twoheadrightarrow twoheadleftarrow leftrightarrows rightleftarrows leftrightharpoons leftleftarrows rightrightarrows rightsquigarrow leftrightsquigarrow Lsh Rsh curvearrowleft curvearrowright looparrowleft looparrowright circlearrowleft circlearrowright multimap leadsto',
  'amssymb',
);
native(
  'Operators & symbols',
  'forall exists neg land lor wedge vee cap cup bigcap bigcup setminus emptyset infty aleph Re Im wp nabla partial ell hbar imath jmath sum prod coprod int oint uplus sqcup sqcap bigsqcup biguplus times div cdot ast star circ bullet pm mp oplus otimes odot ominus oslash bigoplus bigotimes bigodot amalg bigwedge bigvee wr dagger ddagger flat natural sharp top bot angle triangle Box Diamond lfloor rfloor lceil rceil langle rangle vert Vert ldots cdots vdots ddots dots lbrace rbrace backslash',
);
native(
  'Operators & symbols',
  'iint iiint iiiint idotsint lvert rvert lVert rVert dotsc dotsb dotso dotsm dotsi',
  'amsmath',
);
native(
  'Operators & symbols',
  'varnothing complement nexists smallsetminus eth beth gimel daleth Bbbk hslash Finv mho square blacksquare lozenge blacklozenge checkmark circledast circledcirc circleddash boxdot boxplus boxtimes boxminus bigstar divideontimes intercal circledS measuredangle sphericalangle ltimes rtimes leftthreetimes rightthreetimes',
  'amssymb',
);
literal('Arrows', [
  ['inj', '\\hookrightarrow', 'Injection'],
  ['surj', '\\twoheadrightarrow', 'Surjection'],
  ['iso', '\\cong', 'Isomorphism relation'],
  ['isoto', '\\xrightarrow{\\sim}', 'Isomorphism arrow'],
]);
literal('Operators & symbols', [
  ['ellipsis ellipses', '\\dots', 'Ellipsis'],
  ['tensor', '\\otimes', 'Tensor product'],
  ['directsum', '\\oplus', 'Direct sum'],
  ['disjointunion', '\\sqcup', 'Disjoint union'],
  ['powerset', '\\mathcal{P}', 'Power set'],
  ['intersect', '\\cap', 'Intersection'],
  ['union', '\\cup', 'Union'],
  ['intersection', '\\bigcap', 'Indexed intersection'],
  ['bigunion', '\\bigcup', 'Indexed union'],
  ['suchthat', '\\mid', 'Set-builder separator'],
  ['braL', '\\langle', 'Left Dirac bracket'],
  ['ketR', '\\rangle', 'Right Dirac bracket'],
  ['dag', '\\dagger', 'Dagger or adjoint'],
  ['ddag', '\\ddagger', 'Double dagger'],
  ['planck', '\\hbar', 'Reduced Planck constant'],
  ['dalembert', '\\square', 'Wave operator'],
]);

function argumentCommands(names, args, description, pkg) {
  for (const name of words(names)) {
    add(name, '\\' + name, 'Math constructions', description, { args });
    if (pkg) dependencies.set(name, pkg);
  }
}
argumentCommands('frac', 2, 'Fraction');
argumentCommands('dfrac tfrac', 2, 'Display or inline fraction', 'amsmath');
argumentCommands('sqrt', 1, 'Square root');
argumentCommands('binom dbinom tbinom', 2, 'Binomial coefficient', 'amsmath');
argumentCommands(
  'bar hat tilde vec dot ddot check acute grave breve mathring underline overline widehat widetilde overbrace underbrace overrightarrow overleftarrow',
  1,
  'Math accent or decoration',
);
argumentCommands('overset underset stackrel', 2, 'Place one expression over or under another');
argumentCommands('xrightarrow xleftarrow', 1, 'Arrow with a label', 'amsmath');
argumentCommands('boldsymbol', 1, 'Bold symbol, including Greek', 'amsmath');
argumentCommands('pmod', 1, 'Congruence modulo');
argumentCommands('text', 1, 'Upright text within math', 'amsmath');
argumentCommands('operatorname', 1, 'Upright math operator', 'amsmath');
argumentCommands('substack', 1, 'Stacked limits', 'amsmath');

for (const name of ['mathbb', 'mathfrak', 'Box', 'Diamond']) dependencies.set(name, 'amssymb');
for (const name of ['overset', 'underset', 'operatorname']) dependencies.set(name, 'amsmath');
dependencies.set('mathscr', 'euscript');

export function lookupShorthand(name) {
  return entries.get(name)?.tex ?? null;
}
export function isBareFontShorthand(name) {
  return bareFonts.has(name);
}
export function mathPackagesFor(tex) {
  const needed = new Set();
  for (const match of maskTex(tex).matchAll(/\\([A-Za-z@]+)|\\[\s\S]/g)) {
    const pkg = dependencies.get(match[1]);
    if (pkg) needed.add(pkg);
  }
  return ['amsmath', 'amssymb', 'euscript'].filter((p) => needed.has(p));
}
