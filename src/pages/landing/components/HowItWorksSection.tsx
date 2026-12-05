export default function HowItWorksSection() {
  const steps = [
    {
      icon: 'ri-camera-line',
      title: 'Photograph it',
      description: 'One photo on the shop floor. A volunteer can learn the whole loop in a single shift.',
    },
    {
      icon: 'ri-check-line',
      title: 'Confirm what it is',
      description: 'Category, brand, style, and condition. Correct anything that looks wrong before the price is used.',
    },
    {
      icon: 'ri-price-tag-3-line',
      title: 'Print the ticket and move on',
      description: 'A rail price for about two weeks, a separate online estimate, and a send-online flag. Print the label, then the next item.',
    },
  ];

  return (
    <section id="how" className="py-20 bg-gray-50">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <h2 className="text-3xl font-bold text-center">Built for the rail, not for listing sites</h2>
        <p className="text-center text-gray-600 mt-3 max-w-2xl mx-auto">
          Other tools post stock to marketplaces. Marginn is for the person holding the donation, so prices are quicker and more consistent from one volunteer to the next.
        </p>
        <div className="grid md:grid-cols-3 gap-8 mt-12">
          {steps.map((step) => (
            <div key={step.title}>
              <div className="w-12 h-12 rounded-full text-white flex items-center justify-center mb-4" style={{ backgroundColor: '#1a3d2b' }}>
                <i className={`${step.icon} text-xl`} />
              </div>
              <h3 className="text-lg font-semibold">{step.title}</h3>
              <p className="text-gray-600 mt-2 text-sm leading-relaxed">{step.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
