---
title: "Living in Syrup"
date: 2023-04-23
tags: []
references:
  - text: "Purcell E.M. (1976 June). Life at low Reynolds number. Lyman Laboratory, Harvard University, Cambridge, Massachusetts."
  - text: "ESTV, S. Turner. (2011, July 11). Physics of Life - Life at Low Reynolds Number [Video]. YouTube."
    url: "https://youtu.be/gZk2bMaqs1E"
  - text: "Taylor G. (1967). Film Notes for Low Reynolds Number Flows. National Committee for Fluid Mechanics Films, Cambridge University."
  - text: "Yu T.S. (nd). Elastic Tail Propulsion at Low Reynolds Number, An Experimental Study. Hatsopoulos Microfluids Laboratory, Massachusetts Institute of Technology."
    url: "https://tonysyu.github.io/includes/Quals.pdf"
  - text: "Allan Franklin. (1976). \"Principle of inertia in the Middle Ages\". American Journal of Physics 44, 529-545."
    url: "https://doi.org/10.1119/1.1039"
  - text: "Brian Chan. (2009, May 10). 3 link swimmer, top [Video]. YouTube."
    url: "https://youtu.be/f-sIaYrH45U"
description: "The incredibly odd world of low Reynold's numbers and bacteria"
---

A bacteria swimming at the speed of about 30 microns per second in water, suddenly stops swimming as it senses some danger in the vicinity. How far will it coast before it comes to a halt? The answer is virtually immediately (within 0.1 Angstroms). If one were to draw a parallel to scales that are more familiar to us, it would be as if a person running a race at their full speed, stops within 0.2 millimeters after crossing the finish line! Many ER doctors would agree, for most objects our size, it is quite destructive to stop moving so quickly. This is because inertia is a very significant factor of the mechanics at scales we are used to.

But when observed under the microscope, bacteria seems to live in a world completely devoid of inertia, where it can stop at a moment’s notice. In such a world, Aristotelian mechanics holds, and inertia is no more. This is a world of low Reynolds numbers.

The Reynolds number is a dimensionless quantity, which can be thought of as the ratio of inertial forces to viscous forces. It is given by the following relation:

$$
R = \frac{a v \rho}{\eta}
$$

Here, $$a$$ is the length scale of the object in question, $$v$$ is the relative velocity between the object and the fluid, $$\rho$$ is the density of the fluid within which the object is moving and $$\eta$$ is the viscosity of the fluid.

The Reynolds number is also often written as:

$$
R = \frac{a v}{\nu}
$$

Where $$\nu$$ is the ‘Kinematic viscosity’ of the fluid, which is nothing but the ratio of the viscosity of the fluid with its density. For water, the kinematic viscosity is about $$10^{-2}$$ cm$$^2$$/s.

Engineers use Reynolds numbers while designing airfoils, boats and microfluidics among other things. Our daily experiences are dominated by large Reynolds numbers, and so we have developed a good intuition about movement when large Rs are concerned. By large Rs, we are talking about $$R \sim 10^{4}$$. Bacteria on the other hand, exist with $$R \sim 10^{-4}$$.

## Reciprocal Motion: Can we swim in syrup?

One important aspect of living is movement. Animals in the ocean move to hunt prey, evade predators, and some even move to breathe. Bacteria also are seen to swim towards sources of food or away from danger in many cases. While we very casually said that the bacteria is ‘swimming’, it is not as straightforward as it may sound– We need to think a little more deeply to understand what it means to ‘swim’ at low R, where there is no inertia.

Without inertia, movement that is the same forward and back (reciprocal movement), will not lead to any net displacement. E.M. Purcell in his talk on life at low Reynolds numbers called this the ‘Clamshell Theorem’, saying that a clamshell would not be able to swim at all in low Reynolds number regimes because the fast closing motion it uses to propel itself forwards would be exactly canceled by the slow opening motion. The reason is that the swimming motion is ‘reciprocal’. When reversed in time, the motion looks the same, and hence there is no reason for the clamshell to move in any one direction over the other.

It is important to remember that this is all because of the fact that inertia is no longer in the picture. In water, the clamshell can swim because the fast closing motion imparts an inertia to the body in one direction, which the slow opening motion does not oppose as much. After closing, it can coast a distance before it opens.

Bacteria manage to move in such a paradigm by asymmetric cyclic movement. Asymmetric motions would not have the same forces in the to and fro movements and hence would lead to some displacement. A simple hypothetical animal was proposed by Purcell in his talk to demonstrate this point.

He spoke about a 3-link swimmer (1, 6), which moves by going through a cyclic motion, and is able to move forwards in high Reynolds number regimes. There are, of course, many other configurations of swimmers that can be designed to move like this. One such configuration is using a kind of corkscrew contraption that rotates in a direction, to move forward, as can be seen in the image from G.I Taylor’s demonstration (3). It is in fact like this that bacteria such as E.coli move.

It was a shocking discovery involving smartly designed experiments to find out that E.coli indeed have a rotary machinery at the base of their flagella. But once discovered, it made it very clear how such small creatures manage to move at low Rs.

Engineers are not usually interested in such low values of R, but they do have some applications. Having understood how movement works in low Rs, the concepts can be used in targeted drug delivery systems, minimally invasive surgery, navigated in-situ sensing and so on. Otherwise, being aware of low Rs are also useful when it comes to Hydrodynamic lubrication.

## Race against Diffusion: How far should bacteria swim?

Instinctively, we tend to say bacteria move so that they can get to more food that is suspended in their surroundings. But, at R in the order of $$10^{-4}$$, the surrounding appears so sticky that it moves along with the bacteria. A bug moving essentially takes its ‘surrounding’ with it. So, the way it gets the nutrients is majorly via diffusion. Moving around, stirring the environment and staying still leads to the same amount of nutrients reaching them. If so, then why do they swim?

In Purcell’s words, bacteria “does not move like a cow that is grazing a pasture--it moves to find greener pastures”. In other words, the bacteria move up the concentration gradient of nutrients to reach a place where they are surrounded by a higher concentration of nutrients. This way, more of the nutrients reach the bacteria just by passive diffusion.

Since the bacteria also carry their surroundings with them as they move, they need to go a certain minimum distance to really ‘change their surrounding’, and this magic distance is:

$$
l = \frac{D}{v}
$$

Where $$D$$ is the diffusion constant of the nutrients in the medium, and $$v$$ is the speed of the bacteria. If it reaches distances greater than $$l$$, then it has changed its environment. If it has not, then it is as if the bacteria did not move at all.

## Living in syrup 
Purcell put it well: to feel what a bacterium feels, imagine yourself in a swimming pool full of molasses, and forbid yourself from moving any part of your body faster than a centimetre a minute. In this world, as you gracefully thrash about, you'll realise that any movement is undone immediately, since your limbs have a limited range of motion. To swim, one relies heavily on pushing the water and coasting while slowly resetting to push again. Here, there's no momentum, no coasting. In syrup, you're stuck in place forever. Hopefully you like the taste of molasses. 

E.coli have a striking way of resolving this issue with corkscrew like cilia driven by a <a href="https://pdb101.rcsb.org/motm/300" target="_blank" rel="noopener">molecular motor system</a>, which is probably fascinating enough to have an article of its own. 

The Purcell paper, which I encountered during my Biophysics course at IISER Pune, was quite eye opening for me. I learnt that the physics does not change from one scale to the next, but how it manifests is vastly different from what our intuitions might lead us to believe.  As such, to understand life at different scales, we first have to unlearn a little of what our own scale has taught us! 
