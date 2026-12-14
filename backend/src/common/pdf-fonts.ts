/**
 * FLT-23, ITN-28: pdfkit loads its built-in fonts through a lookup that
 * Vercel's file tracing cannot follow, so a deployed function lacked them and
 * every PDF failed. Naming them here keeps them in the deployment. Import this
 * file wherever a PDF is drawn, and add a font here before using it.
 */
import 'pdfkit/standard-fonts/Helvetica';
import 'pdfkit/standard-fonts/HelveticaBold';
import 'pdfkit/standard-fonts/HelveticaOblique';
