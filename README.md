# Astrophysics & Gravity Lab

An interactive, self-contained computational astrophysics web application built with **React 19 + TypeScript + Vite 6**. All numerical solvers run 100% client-side with zero external runtime API dependencies, `NaN`/`Infinity` clamping guards, DPR-scaled Canvas rendering, and CSV/JSON/PNG export.

Live target: `https://subratsahu3.github.io/astro-gravity-lab/`

## Modules

1. **Gravitational Lensing** (`src/physics/lensing.ts`)
   - Backward ray-tracing lens equation $\vec{\beta} = \vec{\theta} - \vec{\alpha}(\vec{\theta})$ across Point Mass (Schwarzschild), Singular Isothermal Sphere (SIS), and Elliptical SIE + Quadrupole Shear profiles.
   - Interactive draggable source position $(\beta_x, \beta_y)$, Einstein radius $\theta_E$, external shear $\gamma$, ellipticity $\epsilon$, and Sérsic surface brightness profile.
   - Marching-squares Critical Curves ($\det A(\vec{\theta}) = 0$) and source-plane Caustics, plus exact image positions, parities, and total magnification $\mu_{\text{tot}}$.

2. **Black Hole Dynamics** (`src/physics/blackHole.ts`)
   - 4th-order Runge-Kutta (RK4) equatorial geodesic integrator for photons ($\delta=0$) and massive particles ($\delta=1$) in Schwarzschild & Kerr spacetime ($a/M \in [0, 0.998]$).
   - Computes exact analytical landmarks: Event Horizon $r_+$, Prograde/Retrograde Photon Spheres $r_{\text{ph},\mp}$, ISCO $r_{\text{ISCO}}(a)$, Kerr frame-dragging $\omega(r)$, and gravitational redshift $1+z$.
   - Photon impact parameter $b$ sweep & relativistic Doppler-beamed Accretion Disk + exact Bardeen Kerr Shadow contour.

3. **Alternative Gravity vs General Relativity** (`src/physics/altGravity.ts`)
   - **Galaxy Rotation Curve Lab**: Side-by-side comparison of Newtonian Baryons (Hernquist bulge + exact Freeman exponential stellar/gas disks), GR + NFW Dark Matter, MOND ($\mu(x) = x/\sqrt{1+x^2}$), $f(R)$ / Yukawa-screened gravity, and Brans-Dicke with live reduced $\chi^2_\nu$ against realistic galaxy datasets.
   - **Solar-System & Strong-Field PPN Test Bench**: Evaluates Brans-Dicke $\gamma = \frac{1+\omega_{BD}}{2+\omega_{BD}}$, perihelion precession $\Delta\phi$, Shapiro time delay, and solar light deflection against Cassini and VLBI experimental bounds.

## Local Development & Verification

```bash
npm install
npm test
npm run build
```
